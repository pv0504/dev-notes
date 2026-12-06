---
title: "std::unique_ptr: ownership you can see in the type"
description: "What unique_ptr actually guarantees, why it costs nothing over a raw pointer, and the handful of rules that make ownership explicit in an API."
date: 2026-11-30
category: "C++"
tags: ["smart-pointers", "raii", "ownership", "cpp14"]
featured: false
---

Before smart pointers, a function signature like `Widget* make_widget()` told you nothing about who should call `delete`. The answer lived in a comment, a naming convention, or a bug report. `std::unique_ptr` moves that answer into the type system: **exactly one owner, and the owner frees the object when it goes away.**



## Prevents accidental double deletion

With a raw pointer, the default copy copies the pointer but not the array it points to. Both objects then try to delete the same memory:

```cpp
class Vec {
public:
    int* arr = new int[10];

    ~Vec() {
        delete[] arr;
    }
};

int main() {
    Vec a;
    Vec b = a; // Both objects now point to the same array
} // Both destructors try to delete it: undefined behavior
```

Using `std::unique_ptr` makes the class non-copyable by default, so this accidental copy is caught at compile time:

```cpp
#include <memory>

class Vec {
public:
    std::unique_ptr<int[]> arr = std::make_unique<int[]>(10);
};

int main() {
    Vec a;
    // Vec b = a; // Error: unique_ptr cannot be copied
}
```
## The core idea

A `std::unique_ptr<T>` holds a pointer and deletes it in its destructor. It cannot be copied, only moved, so at any moment there is a single owner.

```cpp title="basics.cpp"
#include <memory>
#include <iostream>

struct Widget {
    explicit Widget(int id) : id(id) { std::cout << "Widget " << id << " created\n"; }
    ~Widget() { std::cout << "Widget " << id << " destroyed\n"; }
    int id;
};

int main() {
    auto w = std::make_unique<Widget>(42);   // owns the Widget
    std::cout << "using widget " << w->id << '\n';
}                                            // ~unique_ptr runs, Widget destroyed
```

```bash
g++ -std=c++20 -Wall -Wextra basics.cpp -o basics && ./basics
```

```text
Widget 42 created
using widget 42
Widget 42 destroyed
```

No `delete` anywhere, and the cleanup also happens if an exception leaves `main` early. That is RAII doing its job.

> [!TIP]
> Prefer `std::make_unique<T>(args...)` over `std::unique_ptr<T>(new T(args...))`. It avoids repeating the type, and it keeps `new` out of your code entirely so reviewers can grep for it.

## Copy is deleted, move transfers ownership

The copy constructor and copy assignment are deleted. Moving leaves the source empty (`nullptr`), which is how ownership changes hands.

```cpp
auto a = std::make_unique<Widget>(1);
// auto b = a;            // error: use of deleted copy constructor
auto b = std::move(a);    // ownership moves to b

if (!a) {
    std::cout << "a is now empty\n";
}
```

This is also why a `std::vector<std::unique_ptr<T>>` works: the vector moves elements when it reallocates, it never needs to copy them.

## Ownership in function signatures

The real payoff is in interfaces. The parameter type says what the function does with the object.

| Signature | Meaning |
| --- | --- |
| `void f(std::unique_ptr<T> p)` | `f` takes ownership. Caller must `std::move` in. |
| `void f(std::unique_ptr<T>& p)` | `f` may reseat or reset the caller's pointer. Rare. |
| `void f(T& t)` / `void f(T* t)` | `f` only uses the object. Ownership stays with the caller. |
| `std::unique_ptr<T> make()` | Caller receives ownership. |

```cpp
// Sink: takes ownership
void store(std::unique_ptr<Widget> w) {
    registry.push_back(std::move(w));
}

// Observer: just looks at it
void print(const Widget& w) {
    std::cout << w.id << '\n';
}

auto w = std::make_unique<Widget>(7);
print(*w);              // borrow
store(std::move(w));    // hand over, w is now null
```

> [!IMPORTANT]
> Don't pass `const std::unique_ptr<T>&` just to read the object. It forces callers to own their object through a `unique_ptr` for no reason. Take `const T&` or `const T*` instead.

## It really is zero overhead

With the default deleter, `unique_ptr` is the size of a raw pointer and the generated code is the same as a hand-written `new` / `delete` pair.

```cpp
static_assert(sizeof(std::unique_ptr<int>) == sizeof(int*));
```

A custom deleter can change that. A function pointer deleter adds a pointer to every instance, while a stateless lambda or function object adds nothing thanks to the empty base optimisation.

```cpp
#include <cstdio>

// Stateless deleter: no size cost
struct FileCloser {
    void operator()(std::FILE* f) const noexcept { if (f) std::fclose(f); }
};
using File = std::unique_ptr<std::FILE, FileCloser>;

static_assert(sizeof(File) == sizeof(std::FILE*));

File open_log() {
    return File{std::fopen("app.log", "a")};
}
```

This pattern is a clean way to wrap C APIs (`FILE*`, sockets, `SDL_Window*`, OpenSSL handles) without writing a full class.

## Arrays and polymorphism

`std::unique_ptr<T[]>` calls `delete[]` and provides `operator[]`. Most of the time a `std::vector<T>` is still the better choice, but the array form is handy for fixed buffers handed to C code.

```cpp
auto buf = std::make_unique<char[]>(4096);   // value-initialised, so zeroed
buf[0] = 'x';
```

For polymorphic types, the base class needs a virtual destructor, otherwise deleting through `unique_ptr<Base>` is undefined behaviour.

```cpp
struct Shape {
    virtual ~Shape() = default;
    virtual double area() const = 0;
};

struct Circle : Shape {
    double r;
    explicit Circle(double r) : r(r) {}
    double area() const override { return 3.14159 * r * r; }
};

std::unique_ptr<Shape> s = std::make_unique<Circle>(2.0);  // implicit upcast
```

## Pitfalls I ran into

> [!WARNING]
> `release()` does **not** delete the object. It gives you the raw pointer and gives up ownership. If you meant "destroy it now", use `reset()`.

```cpp
auto p = std::make_unique<Widget>(3);
Widget* raw = p.release();   // p is empty, you now own raw
delete raw;                  // your job now

auto q = std::make_unique<Widget>(4);
q.reset();                   // destroys Widget 4 immediately
```

A few more:

- **Two owners from one raw pointer.** Constructing two `unique_ptr`s from the same `new` result leads to a double delete. `make_unique` makes this hard to do by accident.
- **Using after move.** After `std::move(p)`, `p` is guaranteed to be `nullptr`. Dereferencing it is a null dereference, not a stale pointer, but it is still a bug.
- **`get()` outliving the owner.** A raw pointer from `get()` is only valid while the `unique_ptr` still owns the object.

## When to reach for something else

- Shared lifetime with no clear single owner: `std::shared_ptr`, and think hard first.
- Non-owning reference that may outlive the object: `std::weak_ptr` (only with `shared_ptr`).
- A value that just needs to live on the stack or inside another object: no pointer at all.

## Takeaways

- `unique_ptr` encodes single ownership in the type and frees the object automatically.
- It is move-only, and moving is how ownership is transferred.
- Use it in signatures to document intent: by value means "I take it", `T&` means "I borrow it".
- Default deleter and stateless custom deleters cost nothing over a raw pointer.
