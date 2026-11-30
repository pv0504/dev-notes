---
title: "RAII and scope guards: cleanup that can't be forgotten"
description: "Tie every resource to an object's lifetime, and the cleanup runs on every exit path, including exceptions. Plus a tiny scope_exit you can write in ten lines."
date: 2026-11-28
category: "Memory & Ownership"
tags: ["raii", "exceptions", "ownership"]
---

**Resource Acquisition Is Initialization** is a terrible name for a great idea: acquire a resource in a constructor, release it in the destructor. Because C++ runs destructors deterministically when a scope ends, the release happens on every path out of the scope: normal return, early `return`, `break`, or an exception.

## The problem it solves

```cpp
void process(const char* path) {
    std::FILE* f = std::fopen(path, "r");
    if (!f) return;

    if (!validate(f)) {
        return;                  // leak: forgot fclose
    }
    parse(f);                    // if this throws, leak
    std::fclose(f);
}
```

Every new exit path is another chance to forget the cleanup. RAII removes the choice.

```cpp
void process(const char* path) {
    std::ifstream in(path);      // opened here
    if (!in) return;
    if (!validate(in)) return;   // closed here
    parse(in);                   // or here, even if parse throws
}                                // or here
```

## Locks are the classic example

```cpp
#include <mutex>

std::mutex m;
std::vector<int> shared;

void add(int x) {
    std::scoped_lock lock(m);    // locks in the constructor
    shared.push_back(x);         // may throw std::bad_alloc
}                                // unlocks in the destructor, always
```

With manual `m.lock()` / `m.unlock()`, an exception from `push_back` would leave the mutex locked forever and deadlock the next caller.

> [!NOTE]
> `std::scoped_lock` (C++17) can lock several mutexes at once with deadlock avoidance: `std::scoped_lock lock(a, b);`. Use `std::unique_lock` when you need to unlock early or use a condition variable.

## Writing a scope guard

Sometimes the cleanup is a one-off and writing a class for it feels heavy. A scope guard runs any callable at the end of the scope.

```cpp title="scope_exit.hpp"
#include <utility>

template <class F>
class scope_exit {
public:
    explicit scope_exit(F f) noexcept : f_(std::move(f)) {}
    ~scope_exit() { if (active_) f_(); }

    scope_exit(const scope_exit&) = delete;
    scope_exit& operator=(const scope_exit&) = delete;

    void release() noexcept { active_ = false; }

private:
    F f_;
    bool active_ = true;
};
```

Class template argument deduction (C++17) makes it pleasant to use:

```cpp
void transfer(Account& from, Account& to, int amount) {
    from.withdraw(amount);
    scope_exit rollback([&] { from.deposit(amount); });

    to.deposit(amount);          // if this throws, rollback runs
    rollback.release();          // success: keep the withdrawal
}
```

The `release()` pattern gives you commit-or-rollback semantics with very little code.

> [!WARNING]
> Destructors are implicitly `noexcept`. If the cleanup lambda throws while the stack is already unwinding from another exception, the program calls `std::terminate`. Keep cleanup code non-throwing.

## Order of destruction

Locals are destroyed in reverse order of construction, which is almost always what you want: things that depend on earlier objects go away first.

```cpp
{
    Connection conn = connect();       // 1st constructed
    Transaction tx(conn);              // 2nd, depends on conn
    tx.commit();
}                                      // tx destroyed first, then conn
```

Members follow the same rule: they are destroyed in reverse order of *declaration*, regardless of the order in the constructor's initialiser list.

## Takeaways

- Put every resource (memory, files, locks, sockets, GPU handles) inside an object whose destructor releases it.
- Cleanup then happens on every exit path, exceptions included.
- `std::scoped_lock`, `std::unique_ptr`, `std::fstream` and `std::vector` are all RAII types already.
- For one-off cleanup, a small `scope_exit` with `release()` gives you rollback for free.
