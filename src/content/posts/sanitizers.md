---
title: "Catching memory bugs with AddressSanitizer and UBSan"
description: "Two compiler flags that find use-after-free, buffer overflows and undefined behaviour in seconds. How to enable them, read the reports and wire them into CMake."
date: 2026-11-24
category: "Tooling"
tags: ["debugging", "sanitizers", "gcc", "clang"]
---

Some bugs only show up as a crash three functions away from the real mistake, or worse, as wrong output with no crash at all. Sanitizers instrument your program at compile time so it stops at the exact line where the bad access happens, with a stack trace.

## Enabling them

Both GCC and Clang support the same flags.

```bash
g++ -std=c++20 -g -O1 -fno-omit-frame-pointer \
    -fsanitize=address,undefined \
    main.cpp -o main
./main
```

- `-g` gives file names and line numbers in reports.
- `-O1` keeps it reasonably fast while preserving useful stack traces.
- `-fno-omit-frame-pointer` makes stack traces more reliable.

> [!NOTE]
> ASan typically slows a program down by about 2x and uses noticeably more memory. Fine for tests and debugging, not for release builds.

## A use-after-free

```cpp title="uaf.cpp"
#include <vector>
#include <iostream>

int main() {
    std::vector<int> v = {1, 2, 3};
    int* p = &v[0];
    v.push_back(4);          // reallocates, p now dangles
    std::cout << *p << '\n';
}
```

```shell
$ g++ -g -fsanitize=address uaf.cpp -o uaf && ./uaf
=================================================================
==4123==ERROR: AddressSanitizer: heap-use-after-free on address 0x502000000010
READ of size 4 at 0x502000000010 thread T0
    #0 0x401a2b in main uaf.cpp:8
0x502000000010 is located 0 bytes inside of 12-byte region
freed by thread T0 here:
    #0 0x7f3c... in operator delete(void*, unsigned long)
    #1 0x401f4e in std::vector<int>::_M_realloc_insert ...
    #3 0x401a10 in main uaf.cpp:7
previously allocated by thread T0 here:
    #1 0x401c82 in std::vector<int>::vector(std::initializer_list<int>) ...
    #2 0x40199d in main uaf.cpp:5
```

Read it top to bottom: *what* went wrong (`heap-use-after-free`, read of 4 bytes), *where* (line 8), *who freed it* (`push_back` on line 7) and *who allocated it* (line 5). That is the whole story of the bug.

## Undefined behaviour

UBSan catches things like signed overflow, misaligned access, invalid shifts and out-of-range enum values.

```cpp title="ub.cpp"
#include <climits>
#include <iostream>

int main() {
    int x = INT_MAX;
    x += 1;                         // signed overflow: UB
    int shift = 40;
    std::cout << (1 << shift) << '\n';  // shift exponent too large: UB
}
```

```shell
$ clang++ -g -fsanitize=undefined ub.cpp -o ub && ./ub
ub.cpp:6:7: runtime error: signed integer overflow: 2147483647 + 1 cannot be represented in type 'int'
ub.cpp:8:20: runtime error: shift exponent 40 is too large for 32-bit type 'int'
```

> [!TIP]
> By default UBSan prints and continues. Add `-fno-sanitize-recover=all` to make it abort on the first error, which is what you want in CI.

## Wiring it into CMake

A build option keeps sanitizers out of normal builds.

```cmake title="CMakeLists.txt"
option(ENABLE_SANITIZERS "Build with ASan and UBSan" OFF)

if(ENABLE_SANITIZERS)
  add_compile_options(-fsanitize=address,undefined -fno-omit-frame-pointer -fno-sanitize-recover=all)
  add_link_options(-fsanitize=address,undefined)
endif()
```

```bash
cmake -B build-asan -DENABLE_SANITIZERS=ON -DCMAKE_BUILD_TYPE=Debug
cmake --build build-asan -j
ctest --test-dir build-asan --output-on-failure
```

## Useful runtime options

Sanitizers read options from environment variables.

```bash
export ASAN_OPTIONS=detect_leaks=1:abort_on_error=1:strict_string_checks=1
export UBSAN_OPTIONS=print_stacktrace=1
```

## What they can't do together

| Sanitizer | Flag | Finds | Combine with ASan? |
| --- | --- | --- | --- |
| AddressSanitizer | `-fsanitize=address` | out-of-bounds, use-after-free, leaks | — |
| UndefinedBehaviorSanitizer | `-fsanitize=undefined` | overflow, bad shifts, misalignment | yes |
| ThreadSanitizer | `-fsanitize=thread` | data races | **no** |
| MemorySanitizer (Clang) | `-fsanitize=memory` | reads of uninitialised memory | **no** |

Run TSan in a separate build.

## Takeaways

- `-fsanitize=address,undefined -g` should be the default for debug and test builds.
- ASan reports tell you what, where, who freed and who allocated. Read them top to bottom.
- Make UBSan fatal in CI with `-fno-sanitize-recover=all`.
- ThreadSanitizer and MemorySanitizer need their own builds.
