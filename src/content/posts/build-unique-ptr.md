---
title: "Building a unique_ptr to see why its rules exist"
description: "A sixty-line unique_ptr built one decision at a time: move-only ownership, the order inside reset(), a deleter that costs zero bytes, explicit constructors and perfect forwarding. Each rule comes with what breaks without it."
date: 2026-12-05
category: "C++"
tags: ["smart-pointers", "ownership", "templates", "cpp20"]
---
 
The earlier article on `std::unique_ptr` is about using it. This one builds it. Every line is important because something breaks without it.
 
We will add one decision at a time and look at what goes wrong when you skip it. The full file is at the end, and it compiles with `g++ -std=c++20`.
 
## Move-only: delete the copy, steal on move
 
A `UniquePtr` is a promise that exactly one object frees the resource. Copying would create two owners and a double free, so copying is deleted. Only a move, which transfers ownership, is allowed.
 
```cpp
UniquePtr(const UniquePtr&) = delete;
UniquePtr& operator=(const UniquePtr&) = delete;

UniquePtr* release() noexcept {
    T* old = ptr_;
    ptr_ = nullptr;
    return old;
}
UniquePtr(UniquePtr&& o) noexcept
    : ptr_(o.release()), del_(std::move(o.del_)) {}
```
 
The move constructor takes the pointer with `release()`, which returns it and sets the source to `nullptr`. The moved-from object is still valid, just empty, and its destructor sees null and does nothing.
 
Move assignment has to free whatever the target already owns, then take the new pointer. It also has to survive `p = std::move(p)`.
 
```cpp
UniquePtr& operator=(UniquePtr&& o) noexcept {
    if (this != &o) {
        reset(o.release());
        del_ = std::move(o.del_);
    }
    return *this;
}
```
 
> [!NOTE]
> Mark the moves `noexcept`. When a `std::vector` grows, it moves its elements only if the move cannot throw (it uses `std::move_if_noexcept`). A move that just swaps pointers has no reason to throw, so say so.
 
## reset(): store first, delete second
 
`reset` replaces the owned pointer, and the order of its two steps matters.
 
```cpp del={2-3} ins={4-5}
void reset(T* p = nullptr) noexcept {
    if (ptr_) del_(ptr_);
    ptr_ = p;
    T* old = std::exchange(ptr_, p);
    if (old) del_(old);
}
```
 
The red version runs the deleter while `ptr_` still points at the object being destroyed. If that object's destructor looks at its owner, it finds a pointer to itself, halfway through destruction. The green version stores the new pointer first, so the owner is already in its final state when the destructor runs.
 
To see it, I gave a `Thing` a destructor that asks its owner what it holds:
 
```text
delete first, then store:
  owner still holds: the object being destroyed
store first, then delete:
  owner still holds: nullptr
```
 
The `if (old)` check also gives you the contract that the deleter never runs for a null pointer. That matters when the deleter is something like `fclose`, which does not accept null. The destructor is simply `reset()`.
 
## The deleter, and why it can cost zero bytes
 
The deleter is a template parameter `D`, so calling it is resolved at compile time and can be inlined. The default, `DefaultDelete<T>`, calls `delete`. For a C handle you pass your own:
 
```cpp
struct FileCloser {
    void operator()(std::FILE* f) const noexcept {
        if (f) std::fclose(f);
    }
};
 
UniquePtr<std::FILE, FileCloser> file(std::fopen("log.txt", "a"));
```
 
The catch is size. Every object needs its own address, so even an empty class used as a data member takes 1 byte, and padding turns that into 8 next to a pointer.
 
```text
plain member:
+------------------+------------------------+
| ptr_  (8 bytes)  | del_ (1) + padding (7) |   16 bytes
+------------------+------------------------+
 
[[no_unique_address]]:
+------------------+
| ptr_  (8 bytes)  |   del_ takes no space     8 bytes
+------------------+
```
 
One attribute fixes it:
 
```cpp "[[no_unique_address]]"
T* ptr_ = nullptr;
[[no_unique_address]] D del_;
```
 
Measured on `g++` 13, x86-64:
 
```text
raw pointer                         8
plain member deleter                16
[[no_unique_address]] deleter       8
FILE*, FileCloser (empty functor)   8
FILE*, function pointer deleter     16
```
 
A function pointer deleter has real state, the pointer itself, so it costs 8 extra bytes. An empty functor like `FileCloser` costs nothing.
 
> [!NOTE]
> `[[no_unique_address]]` is C++20, and MSVC spells it `[[msvc::no_unique_address]]`. Before C++20 the same effect came from inheriting privately from the deleter (the empty base optimisation). It only helps when the empty member has a different type from its neighbours, because two members of the same type cannot share an address.
 
## explicit: ownership should be visible at the call site
 
```cpp
explicit UniquePtr(T* p) noexcept : ptr_(p) {}
UniquePtr(std::nullptr_t) noexcept {}      // implicit, so p = nullptr works
```
 
Without `explicit`, any function taking a `UniquePtr<int>` could be called with a raw pointer that something else owns, and both would free it. With it, the `new` has to be written right where ownership starts:
 
```cpp
UniquePtr<int> p = new int(3);     // error: would silently take ownership
UniquePtr<int> q(new int(3));      // ok
```
 
```text
error: conversion from 'int*' to non-scalar type 'mini::UniquePtr<int>' requested
```
 
`operator bool` is explicit for the same reason, so a smart pointer cannot be used as an integer. `if (p)` still works.
 
## make_unique has to forward
 
```cpp
template <class T, class... Args>
UniquePtr<T> make_unique(Args&&... args) {
    return UniquePtr<T>(new T(std::forward<Args>(args)...));
}
```
 
`Args&&` is a forwarding reference: it binds to lvalues and rvalues and remembers which. But once it has a name, `args` is an lvalue inside the function, so without `std::forward` every argument is passed on as an lvalue and gets copied. I tested it with a type that prints when it is copied or moved:
 
```text
with std::forward:    moved
without std::forward: copied
```
 
Parentheses in `new T(...)` are deliberate. Braces would prefer `initializer_list` constructors and forbid narrowing.
 
> [!WARNING]
> Call it as `mini::make_unique<T>(...)`. An unqualified call with `std::` arguments also finds `std::make_unique` through argument-dependent lookup, and the compiler stops with `call of overloaded 'make_unique<Foo>(std::vector<int>)' is ambiguous`.
 
## Derived to Base, never the reverse
 
```cpp
template <class U, class E>
    requires std::is_convertible_v<U*, T*> && std::is_convertible_v<E, D>
UniquePtr(UniquePtr<U, E>&& o) noexcept
    : ptr_(o.release()), del_(std::forward<E>(o.get_deleter())) {}
```
 
This lets a `UniquePtr<Derived>` move into a `UniquePtr<Base>`. The `requires` clause keeps the opposite direction from compiling, and it makes `std::is_convertible` give a truthful answer instead of an error deep inside the body.
 
Two details. The constructor is not `explicit`, so `UniquePtr<Base> b = UniquePtr<Derived>(...)` works. And the deleter has to convert too, which is why `DefaultDelete` has its own converting constructor. Deleting through a `Base*` is still undefined behaviour unless `~Base` is virtual.
 
## The whole thing
 
```cpp title="unique_ptr.hpp"
#include <cstddef>
#include <type_traits>
#include <utility>
 
namespace mini {
 
template <class T>
struct DefaultDelete {
    constexpr DefaultDelete() noexcept = default;
    template <class U, class = std::enable_if_t<std::is_convertible_v<U*, T*>>>
    DefaultDelete(const DefaultDelete<U>&) noexcept {}
    void operator()(T* p) const noexcept { delete p; }
};
 
template <class T, class D = DefaultDelete<T>>
class UniquePtr {
    T* ptr_ = nullptr;
    [[no_unique_address]] D del_;
 
public:
    UniquePtr() noexcept = default;
    UniquePtr(std::nullptr_t) noexcept {}
    explicit UniquePtr(T* p) noexcept : ptr_(p) {}
 
    UniquePtr(const UniquePtr&) = delete;
    UniquePtr& operator=(const UniquePtr&) = delete;
 
    UniquePtr(UniquePtr&& o) noexcept
        : ptr_(o.release()), del_(std::move(o.del_)) {}
 
    UniquePtr& operator=(UniquePtr&& o) noexcept {
        if (this != &o) {
            reset(o.release());
            del_ = std::move(o.del_);
        }
        return *this;
    }
 
    template <class U, class E>
        requires std::is_convertible_v<U*, T*> && std::is_convertible_v<E, D>
    UniquePtr(UniquePtr<U, E>&& o) noexcept
        : ptr_(o.release()), del_(std::forward<E>(o.get_deleter())) {}
 
    ~UniquePtr() { reset(); }
 
    void reset(T* p = nullptr) noexcept {
        T* old = std::exchange(ptr_, p);
        if (old) del_(old);
    }
 
    T* release() noexcept { return std::exchange(ptr_, nullptr); }
    T* get() const noexcept { return ptr_; }
    D& get_deleter() noexcept { return del_; }
 
    T& operator*() const { return *ptr_; }
    T* operator->() const noexcept { return ptr_; }
    explicit operator bool() const noexcept { return ptr_ != nullptr; }
};
 
template <class T, class... Args>
UniquePtr<T> make_unique(Args&&... args) {
    return UniquePtr<T>(new T(std::forward<Args>(args)...));
}
 
}  // namespace mini
```
 
These compile-time checks pin down everything above. If one fails, the build stops.
 
```cpp
static_assert(!std::is_copy_constructible_v<UniquePtr<int>>);
static_assert(!std::is_copy_assignable_v<UniquePtr<int>>);
static_assert(std::is_nothrow_move_constructible_v<UniquePtr<int>>);
static_assert(std::is_nothrow_move_assignable_v<UniquePtr<int>>);
static_assert(sizeof(UniquePtr<int>) == sizeof(int*));
static_assert( std::is_convertible_v<UniquePtr<Derived>, UniquePtr<Base>>);
static_assert(!std::is_convertible_v<UniquePtr<Base>, UniquePtr<Derived>>);
static_assert(!std::is_convertible_v<int*, UniquePtr<int>>);
```
 
## Takeaways
 
- Delete the copy. A move is `release()` plus moving the deleter, and it is `noexcept`.
- In `reset`, store the new pointer first, then delete the old one, and never run the deleter on null.
- Make the deleter a template parameter and mark the member `[[no_unique_address]]`, so an empty deleter costs 0 bytes and a function pointer costs 8.
- Make the raw-pointer constructor `explicit`. Make the converting constructor constrained and not `explicit`.
- Forward in `make_unique` with `std::forward`, and call it qualified.