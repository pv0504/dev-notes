---
title: "Move semantics without the hand-waving"
description: "Value categories, what std::move really does (it casts), and how the compiler picks a move constructor over a copy."
date: 2026-11-29
category: "Language"
tags: ["move-semantics", "value-categories", "performance", "ownership"]
---

`std::move` is probably the most misleadingly named function in the standard library. It does not move anything. It is a cast that says *"you may steal from this object"*. Whether something actually gets moved depends on which overload the compiler picks next.

## Value categories in one paragraph

Every expression is either an **lvalue** (it has an identity you can take the address of, like a named variable) or an **rvalue** (a temporary, or something marked as expiring). C++11 splits rvalues further into prvalues and xvalues, but for overload resolution the important question is simple: *does this bind to `T&&`?*

```cpp
std::string a = "hello";

std::string&  r1 = a;                  // ok, a is an lvalue
// std::string&& r2 = a;               // error, an lvalue does not bind to &&
std::string&& r3 = std::move(a);       // ok, std::move(a) is an xvalue
std::string&& r4 = a + " world";       // ok, a temporary is a prvalue
```

## std::move is just a cast

Simplified, the standard library implements it like this:

```cpp
template <class T>
constexpr std::remove_reference_t<T>&& move(T&& t) noexcept {
    return static_cast<std::remove_reference_t<T>&&>(t);
}
```

No memory is touched. The cast only changes which constructor or assignment operator wins overload resolution.

## Writing a move constructor

Here is a small owning buffer. Copying allocates and copies bytes, moving just steals the pointer.

```cpp title="buffer.hpp" {14-17,22-29}
#include <cstddef>
#include <cstring>
#include <utility>

class Buffer {
public:
    explicit Buffer(std::size_t n) : size_(n), data_(new char[n]{}) {}
    ~Buffer() { delete[] data_; }

    Buffer(const Buffer& other) : size_(other.size_), data_(new char[other.size_]) {
        std::memcpy(data_, other.data_, size_);
    }

    Buffer(Buffer&& other) noexcept
        : size_(std::exchange(other.size_, 0)),
          data_(std::exchange(other.data_, nullptr)) {}

    Buffer& operator=(const Buffer& other) {
        if (this != &other) { Buffer tmp(other); swap(tmp); }
        return *this;
    }
    Buffer& operator=(Buffer&& other) noexcept {
        Buffer tmp(std::move(other));
        swap(tmp);
        return *this;
    }
    void swap(Buffer& o) noexcept {
        std::swap(size_, o.size_);
        std::swap(data_, o.data_);
    }

private:
    std::size_t size_;
    char* data_;
};
```

The moved-from object is left empty but valid: its destructor still runs, so it must be safe to destroy. That is the contract for standard library types too: *valid but unspecified state*.

> [!IMPORTANT]
> Mark move operations `noexcept`. `std::vector` only moves elements during reallocation if the move constructor cannot throw (via `std::move_if_noexcept`). Otherwise it falls back to copying to keep the strong exception guarantee.

## Seeing it happen

```cpp
#include <vector>
#include <iostream>

struct Noisy {
    Noisy() = default;
    Noisy(const Noisy&) { std::cout << "copy\n"; }
    Noisy(Noisy&&) noexcept { std::cout << "move\n"; }
};

int main() {
    std::vector<Noisy> v;
    v.reserve(4);
    Noisy n;
    v.push_back(n);             // copy
    v.push_back(std::move(n));  // move
    v.push_back(Noisy{});       // move from a temporary
    v.emplace_back();           // constructed in place, neither
}
```

```text
copy
move
move
```

## Don't move on return

Returning a local by value already treats it as an rvalue, and usually the copy is elided completely (NRVO). Adding `std::move` can make things worse because it disables elision.

```cpp
std::vector<int> make() {
    std::vector<int> v(1000);
    return v;               // good: NRVO or implicit move
    // return std::move(v); // pessimisation: forces a move, blocks NRVO
}
```

> [!TIP]
> GCC and Clang warn about this with `-Wpessimizing-move` and `-Wredundant-move`. Both are enabled by `-Wall` in recent compilers.

## The rule of zero

Most classes should not write any of these five special members. If every member already knows how to copy and move itself (`std::string`, `std::vector`, `std::unique_ptr`), the compiler-generated versions do the right thing.

```cpp
struct User {
    std::string name;
    std::vector<int> scores;
    std::unique_ptr<Profile> profile;   // makes User move-only, automatically
};
```

## Takeaways

- `std::move` is a cast to an rvalue reference. Moving happens in the constructor or assignment it selects.
- Moved-from objects must stay destructible and assignable.
- Mark move operations `noexcept` or containers will copy instead.
- Don't `std::move` a local in a `return` statement.
- Prefer the rule of zero and let members handle resources.
