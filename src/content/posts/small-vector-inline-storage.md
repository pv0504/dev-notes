---
title: "Building a Small Vector in C++"
description: "Understand inline storage, memory alignment, std::byte, placement new, object lifetimes, and manual memory management while building a small vector from scratch."
date: 2026-12-12
category: "C++"
tags: ["c++", "memory-management", "low-level-c++"]
---

A `SmallVec<T, N>` is a vector-like container that stores its first `N` elements inside the object itself, instead of allocating memory on the heap.

When it needs more than `N` elements, it moves to heap memory and typically doubles its capacity. For small sizes this avoids heap allocations completely, which helps in low-latency applications.

> [!NOTE] Concepts used in this post
>
> - **Storage is not objects:** allocating memory doesn't automatically give us a usable `T`. We construct objects inside that memory when needed.
> - **Placement new:** constructs an object at an address we already have.
> - **`std::launder`:** gives a usable pointer to an object that already exists at an address. It does not create one.
> - **`std::move_if_noexcept`:** moves if the move constructor can't throw, otherwise copies. If the type can't be copied, it moves anyway.
> - **Aliasing:** two pointers or references refer to the same object.

## Where do the first N elements live?

Inside the object, in an array of raw bytes.

```cpp title="small_vec.hpp" mark={6}
private:
    T* inline_ptr() noexcept { return reinterpret_cast<T*>(storage_); }

    // Raw, correctly aligned bytes for N objects.
    // No T exists here until we placement-new one.
    alignas(T) std::byte storage_[N * sizeof(T)];
    T* data_;                 // points to storage_ or to the heap
    std::size_t size_ = 0;    // how many elements exist
    std::size_t cap_;         // how many elements fit
```

A normal `new T` does two things: it allocates memory, then creates the object in that memory. Here we want only the first part, so the two steps are separated:

- `N * sizeof(T)` gives enough **room** for `N` elements.
- `alignas(T)` makes the array start at an **address** that is valid for a `T`.

A new `SmallVec` starts empty and points to its own storage:

```cpp title="small_vec.hpp"
public:
    SmallVec() noexcept : data_(inline_ptr()), cap_(N) {}
```

## How do I create an object in raw memory?

With placement new. It doesn't allocate anything, it only runs the constructor at the address we give it.

```cpp
new (address) T(arguments...);

::new (static_cast<void*>(data_ + size_)) T(args...);
```

> [!DETAILS] Why convert the pointer to void*?
> A `void*` says "treat this as raw memory, without any type", which is what the standard placement new takes.
>
> A `T*` converts to `void*` automatically, so the code often works without the cast. But a class can provide its own `operator new`. Writing `::new` with a `void*` makes sure we always get the standard one.

## Why not use std::launder in inline_ptr()?

My first version was this:

```cpp del={1}
T* inline_ptr() noexcept { return std::launder(reinterpret_cast<T*>(storage_)); }
```

The problem is that `std::launder` expects a `T` to already exist at that address. When the `SmallVec` is empty, `storage_` is only raw bytes, so this is undefined behaviour.

`inline_ptr()` only needs the address, so the cast is enough. `std::launder` belongs where we access an element that really exists:

```cpp title="small_vec.hpp"
    T& operator[](std::size_t i) noexcept { return *std::launder(data_ + i); }
    std::size_t size() const noexcept { return size_; }
```

> [!IMPORTANT] Remember
> - `reinterpret_cast` only changes how we look at the address.
> - Placement new creates the object.
> - `std::launder` gives a usable pointer to an object that already exists.

## How do I know if it is using inline storage or the heap?

Check whether `data_` points to our own storage.

```cpp title="small_vec.hpp"
    bool is_inline() const noexcept {
        return static_cast<const void*>(data_) == static_cast<const void*>(storage_);
    }
```

We only compare addresses here, so it works even when the container is empty.

## How do I add an element?

If there is space, construct the element at the end. If not, grow first.

```cpp title="small_vec.hpp" mark={4-5}
    template <class... Args>
    T& emplace_back(Args&&... args) {
        if (size_ == cap_) return grow_and_emplace(std::forward<Args>(args)...);
        T* p = ::new (static_cast<void*>(data_ + size_)) T(std::forward<Args>(args)...);
        ++size_;
        return *p;
    }
```

> [!WARNING] Increase size_ only after construction
> If we write `data_[size_++]` and the constructor of `T` throws, `size_` counts an element that doesn't exist. The destructor would then destroy an object that was never created.

## What happens when it is full?

We allocate a bigger block, construct the new element, move the old elements, and then free the old memory.

```cpp title="small_vec.hpp" mark={10,13}
private:
    template <class... Args>
    T& grow_and_emplace(Args&&... args) {
        const std::size_t new_cap = cap_ * 2;
        T* fresh = allocate(new_cap);
        std::size_t built = 0;
        T* p = nullptr;
        try {
            // 1. New element first: args may refer to an old element.
            p = ::new (static_cast<void*>(fresh + size_)) T(std::forward<Args>(args)...);
            // 2. Then bring the old elements over.
            for (; built < size_; ++built)
                ::new (static_cast<void*>(fresh + built)) T(std::move_if_noexcept((*this)[built]));
        } catch (...) {
            std::destroy_n(fresh, built);
            if (p) std::destroy_at(p);
            deallocate(fresh);
            throw;
        }
        // 3. Nothing can throw now, so drop the old elements and switch.
        std::destroy_n(data_, size_);
        if (!is_inline()) deallocate(data_);
        data_ = fresh;
        cap_ = new_cap;
        ++size_;
        return *p;
    }

    static T* allocate(std::size_t n) {
        return static_cast<T*>(::operator new(n * sizeof(T), std::align_val_t{alignof(T)}));
    }
    static void deallocate(T* p) noexcept {
        ::operator delete(p, std::align_val_t{alignof(T)});
    }
```

> [!DETAILS] Why construct the new element first?
> Because of aliasing. In `v.emplace_back(v[0])`, the argument refers to an element inside the old memory. If we moved the old elements first, `v[0]` would already be moved-from when we copy it.

> [!DETAILS] Why std::move_if_noexcept and not std::move?
> If a move throws halfway, some old elements are already changed and we can't go back. Copying leaves the old elements untouched, so the container stays as it was. When moving can't throw, we move because it is faster.

## How does moving a SmallVec work?

It depends on where the elements live. On the heap we can steal the pointer. Inline we can't, because the memory belongs to the other object.

```cpp title="small_vec.hpp" mark={4,9}
public:
    SmallVec(SmallVec&& o) noexcept(std::is_nothrow_move_constructible_v<T>) : SmallVec() {
        if (o.is_inline()) {
            std::uninitialized_move_n(o.data_, o.size_, data_);
            size_ = o.size_;
            std::destroy_n(o.data_, o.size_);
            o.size_ = 0;
        } else {
            data_ = std::exchange(o.data_, o.inline_ptr());
            size_ = std::exchange(o.size_, 0);
            cap_ = std::exchange(o.cap_, N);
        }
    }
```

- `: SmallVec()` runs the default constructor first, so the new object starts empty with its inline storage ready.
- `noexcept(std::is_nothrow_move_constructible_v<T>)` promises not to throw only when moving a `T` can't throw.
- The moved-from object is left empty and can be used again.

So moving a `std::vector` is always `O(1)`, but moving an inline `SmallVec` is `O(n)`.

## How is everything cleaned up?

Destroy the elements, then free the memory only if it came from the heap.

```cpp title="small_vec.hpp"
    ~SmallVec() {
        std::destroy_n(data_, size_);
        if (!is_inline()) deallocate(data_);
    }
```

We created the objects by hand, so we must destroy them by hand. The inline bytes disappear together with the `SmallVec`.

This version can't be copied: because we wrote a move constructor, the compiler deletes the copy operations.

## When is SmallVec a bad choice?

- **`N` is too big:** every `SmallVec` carries `N * sizeof(T)` bytes, even when empty.
- **It usually grows past `N`:** we pay for the inline space and also for the heap.
- **It is moved often while inline:** each element has to be moved one by one.

## Test yourself

> [!DETAILS] What is the difference between alignas(T) and N * sizeof(T)?
> `alignas(T)` controls where the storage starts. `N * sizeof(T)` controls how big it is.

> [!DETAILS] Does std::launder create an object?
> No. Placement new creates it. `std::launder` needs the object to already exist.

> [!DETAILS] Why can't we steal inline storage?
> The elements live inside the old object, and that memory goes away with it.

> [!DETAILS] Why is ++size_ written after placement new?
> If the constructor throws, `size_` must not count an element that was never created.

## what is wrong in this code?

```cpp mark={5}
SmallVec(std::initializer_list<T> il) : SmallVec() {
    if (il.size() > N) {
        throw std::length_error("initializer_list size exceeds inline capacity");
    }
    size_ = il.size();
    for (const auto& x : il) {
        push_back(x);
    }
} 
```
- you set ``size_`` to ``it.size()`` initally, but even in ``push_back()`` ``size_`` increases.
- so it is double increase in size.


## What is the difference between `new T`, `::operator new(sizeof(T))` and placement new?

- **`new T`** is an expression that does two things: <mark>it allocates memory</mark> (via `operator new`) <mark>and constructs a `T`</mark> in it.
- **`::operator new(sizeof(T))`** is just a function that <mark>returns raw, uninitialised bytes. It constructs nothing.</mark>
- **`::new (p) T(...)`** (placement new) <mark>constructs a `T` in memory</mark> you already have. It <mark>allocates nothing</mark>.

Cleanup mirrors each one:

| Create | Allocates | Constructs | Clean up with | What cleanup does |
|---|---|---|---|---|
| `new T` | yes | yes | `delete p` | destroys, then frees |
| `::operator new(sizeof(T))` | yes | no | `::operator delete(p)` | only frees |
| `::new (p) T(...)` | no | yes | `p->~T()` | only destroys |

```cpp
// Both steps together
T* a = new T(args...);
delete a;

// The same steps, done separately
void* mem = ::operator new(sizeof(T));   // allocate
T* p = ::new (mem) T(args...);           // construct
p->~T();                                 // destroy
::operator delete(mem);                  // free
```

> [!NOTE]
> **The **::** in front** means "use the global version". A class can define its own operator new, and **::** makes sure you skip any such overload and get the standard one.
>
> Don't mix the pairs: memory from ::operator new must be freed with ::operator delete, not delete or delete[].


## what is wrong in this move constructor code?
```cpp
SmallVec(SmallVec&& o) noexcept(std::is_nothrow_move_constructible_v<T>) : SmallVec() {
    for(auto &i : o) push_back(std::move(i));
}                   
```

1. It doesn't take the heap buffer.

If o has spilled, say 1000 elements, this allocates a new buffer, possibly several times as it grows, and moves all 1000 elements. o's buffer is then left unused. A move should just take the pointer: 3 assignments, no allocation.

2. It can throw inside noexcept.

When o has more than N elements, push_back has to grow, and ::operator new can throw std::bad_alloc. Your constructor is noexcept for types like int, so that exception calls std::terminate and the program dies.

3. o keeps its size.

Its elements are moved-from but still alive. That's legal, but users expect a moved-from vector to be empty.

```cpp mark={6} note="6|might forgot this" note="4|might forgot this"
    SmallVec(SmallVec&& o) noexcept(std::is_nothrow_move_constructible_v<T>) : SmallVec() {
        if(o.is_inline()) {
            for(auto &i : o) push_back(std::move(i));
            o.clear();
        } else {
            free_heap();
            data_ = o.data_; size_ = o.size_; cap_ = o.cap_;
            o.data_ = o.inline_ptr(); o.size_ = 0; o.cap_ = N;
        }
    }
```

## what is the difference between clear() and free_heap()?
- **`clear()`** destroys the **elements** and keeps the memory.
- **`free_heap()`** frees the **memory** and doesn't touch the elements.

```cpp
void clear() noexcept {
    std::destroy_n(data_, size_);   // run the destructors
    size_ = 0;
}

void free_heap() noexcept {
    if (!is_inline()) deallocate(data_);   // give the block back, only if on the heap
}
```

```
start         : heap [ "hi" | "yo" | __ | __ ]    size_ = 2, cap_ = 4
clear()       : heap [  __  |  __  | __ | __ ]    size_ = 0, cap_ = 4, block still yours
free_heap()   : block is gone, data_ is dangling
```

| | `clear()` | `free_heap()` |
|---|---|---|
| Who calls it | users of the vector | only the class itself (private) |
| Vector afterwards | empty, still usable | not usable until `data_` is set again |
| If inline | destroys the elements | does nothing |

**Order matters:** call `clear()` first, then `free_heap()`. If you free first, the destructors would run on memory you no longer own.


## Can lvalue bind to rvalue and viceversa?

| Parameter | Lvalue `a` | Rvalue `std::move(a)` or a temporary |
|---|---|---|
| `T&` | yes | **no** |
| `T&&` | **no** | yes |
| `const T&` | yes | yes |
| `T` (by value) | yes, copies | yes, moves |

```cpp
int a = 5;

int& r1 = a;         // ok
int& r2 = 5;         // error: rvalue to T&

int&& r3 = 5;        // ok
int&& r4 = a;        // error: lvalue to T&&

const int& r5 = a;   // ok
const int& r6 = 5;   // ok
```

`const T&` can accept rvalues because it only reads, so there's no risk of modifying a temporary by mistake.
## Is the capacity 0 at the start?
No, it is `N`. `: SmallVec()` is a **delegating constructor**: it runs the default
constructor first, so `data_` points to the inline storage and `cap_` is `N`.
The first `N` elements need no allocation.

## Why does take(o) work if take accepts SmallVec&?
Because a named variable is an lvalue, even if its type is `SmallVec&&`.
`&&` only controls what callers can pass in. No extra vector is created:
`o` is just another name for the original.

## Why does this loop copy instead of move?
`for (const auto& x : o) push_back(std::move(x));`

`std::move` on a const object gives `const T&&`, which can't bind to `T&&`,
so the `const T&` overload is chosen and it copies. Use `auto& x`.

## Why is it a leak if clear() only resets data_?
`data_` holds the only address of the heap block. If we overwrite it without
freeing the block, nobody can free it anymore.
## CODE
```cpp title="small_vec.hpp"
#pragma once
#include <cstddef>
#include <memory>
#include <new>
#include <stdexcept>
#include <type_traits>
#include <utility>

namespace hft {

template <class T, std::size_t N>
class SmallVec {
    static_assert(N > 0, "inline std::destroy_n capacity must be positive");

public:
    using value_type = T;
    using iterator = T*;
    using const_iterator = const T*;

    SmallVec() noexcept : data_(inline_ptr()), cap_(N) {}
    SmallVec(std::initializer_list<T> il) : SmallVec() {
        for(auto &i : il) push_back(i);
    }            

    SmallVec(const SmallVec& o) : SmallVec() {
        for(auto &i : o) push_back(i);
    }                       
    SmallVec(SmallVec&& o) noexcept(std::is_nothrow_move_constructible_v<T>) : SmallVec() {
        take(o);
    }                            
    SmallVec& operator=(const SmallVec& o) {
        if(this != &o){
            clear();
            for(auto &i : o) push_back(i);
        }
        return *this;
    } 

    SmallVec& operator=(SmallVec&& o) noexcept(std::is_nothrow_move_constructible_v<T>) {
        if(this != &o){
            clear();
            take(o);
        }
        return *this;
    } 

    ~SmallVec() {
        clear();
        free_heap();
    }                                                               

    template <class... Args>
    T& emplace_back(Args&&... args) {                                            
        if(size_ == cap_) return grow_and_emplace_back(std::forward<Args>(args)...);
        T* p = ::new (static_cast<void*>(data_ + size_)) T(std::forward<Args>(args)...);
        ++size_;
        return *p;
    }
    
    void push_back(const T& x) { emplace_back(x); }
    void push_back(T&& x) { emplace_back(std::move(x)); }

    void pop_back() noexcept {
        if(size_>0){
            data_[size_-1].~T();
            --size_;
        }
    }                                                  
    void clear() noexcept {
        std::destroy_n(data_, size_);
        size_ = 0;
    }                                                     
    void reserve(std::size_t n) {
        if(n <= cap_) return;
        T* new_data = allocate(n);
        size_t moved = 0;
        try{
            for(;moved<size_;++moved){
                ::new (static_cast<void*>(new_data+moved)) T(std::move_if_noexcept(data_[moved]));
            }
        } catch(...){
            std::destroy_n(new_data, moved);
            deallocate(new_data);
            throw;
        }
        std::destroy_n(data_, size_);
        free_heap();
        data_ = new_data;
        cap_ = n;
    }                                     

    std::size_t size() const noexcept { return size_; }
    std::size_t capacity() const noexcept { return cap_; }
    bool empty() const noexcept { return size_ == 0; }
    bool is_inline() const noexcept { return data_ == inline_ptr(); }

    T* data() noexcept { return data_; }
    const T* data() const noexcept { return data_; }
    T& operator[](std::size_t i) noexcept { return data_[i]; }
    const T& operator[](std::size_t i) const noexcept { return data_[i]; }
    T& at(std::size_t i) {
        if(i >= size_) throw std::out_of_range("SmallVec::at");
        return data_[i];
    }
    T& back() noexcept { return data_[size_ - 1]; }

    iterator begin() noexcept { return data_; }
    iterator end() noexcept { return data_ + size_; }
    const_iterator begin() const noexcept { return data_; }
    const_iterator end() const noexcept { return data_ + size_; }

private:
    T* inline_ptr() noexcept { return (reinterpret_cast<T*>(storage_)); }
    const T* inline_ptr() const noexcept { return (reinterpret_cast<const T*>(storage_)); }

    alignas(T) std::byte storage_[N * sizeof(T)];
    T* data_;
    std::size_t size_ = 0;
    std::size_t cap_;

    static T* allocate(std::size_t n) {
        return static_cast<T*>(::operator new(n * sizeof(T), std::align_val_t{alignof(T)}));
    }
    static void deallocate(T* p) noexcept {
        ::operator delete(p, std::align_val_t{alignof(T)});
    }

    void free_heap() noexcept { if (!is_inline()) deallocate(data_); }

    void take(SmallVec& o){
        if(o.is_inline()){
            for(auto &i : o) push_back(std::move(i));
            o.clear();
        }else{
            free_heap();
            data_ = o.data_; size_ = o.size_; cap_ = o.cap_;
            o.data_ = o.inline_ptr(); o.size_ = 0; o.cap_ = N;
        }
    }

    template<class... Args>
    T& grow_and_emplace_back(Args&&... args){
        const size_t new_cap = cap_ * 2;
        T* new_data = allocate(new_cap);
        T* p = nullptr;
        size_t moved = 0;
        try{
            p = ::new (static_cast<void*>(new_data+size_)) T(std::forward<Args>(args)...);
            for(;moved<size_;++moved){
                ::new (static_cast<void*>(new_data+moved)) T(std::move_if_noexcept(data_[moved]));
            }
        } catch(...){
            std::destroy_n(new_data, moved);
            if(p) p->~T();
            deallocate(new_data);
            throw;
        }

        std::destroy_n(data_, size_);
        free_heap();
        data_ = new_data;
        cap_ = new_cap;
        ++size_;
        return *p;
    }
};

} 
```
