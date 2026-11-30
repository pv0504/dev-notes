---
title: "constexpr, consteval and constinit: who runs when"
description: "Three keywords that all sound like 'compile time' but promise different things. A practical guide with examples that compile."
date: 2026-11-27
category: "Language"
tags: ["constexpr", "cpp20", "compile-time"]
---

C++20 gave us three keywords that look similar and are easy to mix up. The short version:

| Keyword | Applies to | Promise |
| --- | --- | --- |
| `constexpr` | variables, functions | *Can* be evaluated at compile time. Variables *must* be. |
| `consteval` | functions | *Must* be evaluated at compile time. Every call. |
| `constinit` | variables with static storage | *Initialised* at compile time. The variable stays mutable. |

## constexpr functions: may run at compile time

A `constexpr` function runs at compile time when its result is needed in a constant expression, and at run time otherwise.

```cpp
constexpr unsigned long long factorial(unsigned n) {
    unsigned long long r = 1;
    for (unsigned i = 2; i <= n; ++i) r *= i;
    return r;
}

static_assert(factorial(10) == 3'628'800);   // evaluated by the compiler

int main(int argc, char**) {
    return static_cast<int>(factorial(argc)); // evaluated at run time
}
```

Since C++20, `constexpr` functions can use `try` blocks, virtual calls, `std::vector` and `std::string` (as long as the allocation is freed before evaluation ends), which makes much more code eligible.

> [!TIP]
> `std::is_constant_evaluated()` (C++20) or `if consteval` (C++23) lets one function choose a compile-time friendly algorithm and a fast run-time one, for example using intrinsics only at run time.

## consteval: must run at compile time

An *immediate function* produces a compile error if it cannot be evaluated during compilation. Good for validating inputs that should never reach run time.

```cpp
#include <cstdint>
#include <string_view>

consteval std::uint32_t fnv1a(std::string_view s) {
    std::uint32_t h = 2166136261u;
    for (char c : s) {
        h ^= static_cast<unsigned char>(c);
        h *= 16777619u;
    }
    return h;
}

constexpr auto kTextureId = fnv1a("textures/stone.png");   // hashed by the compiler

void lookup(std::string_view name) {
    // auto h = fnv1a(name);   // error: name is not a constant expression
}
```

This is how `std::format` checks format strings at compile time: the format string type has a `consteval` constructor, so `std::format("{:d}", "text")` fails to compile instead of throwing.

## constinit: no static initialisation order fiasco

Globals initialised by a function call may be initialised at run time, in an unspecified order across translation units. `constinit` forces constant initialisation and errors out if that is not possible. The variable is **not** const.

```cpp
constexpr int compute_default() { return 64; }

constinit int g_pool_size = compute_default();  // OK: done at compile time
// constinit int g_bad = std::rand();           // error: not a constant initialiser

void grow() {
    g_pool_size *= 2;                           // still mutable
}
```

> [!NOTE]
> `constexpr` on a variable implies `const`. `constinit` does not. Use `constinit` for mutable globals and thread-locals you want initialised without any run-time cost or ordering risk.

## Checking what the compiler did

The easiest way to confirm compile-time evaluation is to look at the assembly.

```bash
g++ -std=c++20 -O2 -S -o - hash.cpp | grep -A3 kTextureId
```

```shell
$ clang++ -std=c++20 -O2 -c hash.cpp && nm -C hash.o | grep kTexture
0000000000000000 r kTextureId
```

The value sits in a read-only section, with no hashing code anywhere in the binary.

## Takeaways

- `constexpr` function: *allowed* at compile time. `consteval`: *required*.
- `constexpr` variable: compile-time constant and `const`. `constinit`: compile-time initialised, still mutable.
- Use `consteval` to turn bad inputs into compile errors, and `constinit` to avoid static initialisation order bugs.
