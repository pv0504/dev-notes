---
title: "How AddressSanitizer works, and how to read a double-free report"
description: "Shadow memory and red zones in plain terms, then a real double-free report read line by line: the command to run, what each part means, and the fix."
date: 2026-12-05
category: "C++"
tags: ["debugging", "sanitizers", "asan", "memory"]
---

# AddressSanitizer

## The command

```bash
g++ -std=c++17 -g -O1 -fsanitize=address -fno-omit-frame-pointer main.cpp -o main
ASAN_OPTIONS=detect_leaks=1 ./main
```

`-fsanitize=address` is the switch. `-g` gives file names and line numbers, and the other two flags keep stack traces readable. `detect_leaks=1` runs the leak check when the program exits.

> [!NOTE]
> Some setups add `color=always` to `ASAN_OPTIONS`. It is nice in a terminal, but colour codes end up in your log when you redirect to a file or run in CI, so leave it out there.

## How it works

Two pieces work together: a check the compiler inserts before every memory read and write, and a runtime library that replaces `malloc` and `free` and keeps a table for those checks to look up.

### Shadow memory

The table is called **shadow memory**. Every 8 bytes of your program's memory get 1 shadow byte that says whether those 8 bytes may be touched.

| Shadow byte | Meaning |
| --- | --- |
| `00` | All 8 bytes are addressable |
| `01` to `07` | Only the first N bytes are addressable |
| `fa` | Heap red zone: padding around an allocation |
| `fd` | Freed heap memory |

Finding the shadow byte for an address is a shift and an add, so the check is cheap. Simplified, for a 4-byte store such as `p[i] = 1;`:

```cpp
int8_t s = *(int8_t*)((addr >> 3) + kShadowOffset);
if (s != 0 && ((addr & 7) + 3) >= s)
    __asan_report_store4(addr);          // print the report and abort
```

That extra load and compare on every access is where the roughly 2x slowdown comes from.

### Red zones

ASan's `malloc` hands out more memory than you asked for and marks the extra bytes on both sides as red zones (`fa`). Walk off either end of an allocation and you land on poisoned memory.

```cpp title="overflow.cpp"
int main() {
    volatile int* p = new int[10];   // 40 bytes
    p[10] = 1;                       // one int past the end
}
```

The `volatile` only stops the optimiser from deleting the write, which it would otherwise do. The report, trimmed:

```text
==296==ERROR: AddressSanitizer: heap-buffer-overflow ...
WRITE of size 4 at 0x504000000038 thread T0
    #0 0x561fe92ba1f0 in main overflow.cpp:3
...
0x504000000038 is located 0 bytes after 40-byte region [0x504000000010,0x504000000038)
...
Shadow bytes around the buggy address:
=>0x504000000000: fa fa 00 00 00 00 00[fa]fa fa fa fa fa fa fa fa
```

The last line is the shadow memory around the bad address. Each cell is 8 bytes and the touched cell is in brackets. Left to right: `fa fa` is a 16-byte left red zone, the five `00` cells are your 40 bytes, and `[fa]` is the right red zone, where the write landed.

### Free and the quarantine

`delete` does not return memory to the allocator straight away. ASan marks it `fd` (freed) and holds it in a **quarantine**. Any access to it is reported as `heap-use-after-free`, and freeing it again is a double-free. The quarantine is finite, so a stale pointer used very long after the free can slip through.

## Reading a double-free report

A small class that owns an array. See if you can spot the bug.

```cpp title="main.cpp"
class vec {
public:
    vec() {
        data_ = new int[10];
    }
    ~vec() {
        delete[] data_;
    }
private:
    int* data_;
};

int main() {
    vec a;
    vec b = a;
}
```

Compile it with the command above, then run it:

```shell
$ ASAN_OPTIONS=detect_leaks=1 ./main
```

```text
=================================================================
==290==ERROR: AddressSanitizer: attempting double-free on 0x504000000010 in thread T0:
    #0 0x7f6b4beff1f8 in operator delete[](void*) ...
    #1 0x557f3f179358 in vec::~vec() main.cpp:7
    #2 0x557f3f179358 in main main.cpp:16
    ...

0x504000000010 is located 0 bytes inside of 40-byte region [0x504000000010,0x504000000038)
freed by thread T0 here:
    #0 0x7f6b4beff1f8 in operator delete[](void*) ...
    #1 0x557f3f179336 in vec::~vec() main.cpp:7
    #2 0x557f3f179336 in main main.cpp:16
    ...

previously allocated by thread T0 here:
    #0 0x7f6b4befe6c8 in operator new[](unsigned long) ...
    #1 0x557f3f1792bb in vec::vec() main.cpp:4
    #2 0x557f3f1792bb in main main.cpp:14
    ...

SUMMARY: AddressSanitizer: double-free ... in operator delete[](void*)
==290==ABORTING
```

Frames from `#3` on are libc start-up code and paths inside ASan are shortened to `...`. Read the report in this order:

1. **Headline.** `attempting double-free on 0x504000000010`: what went wrong, and on which address.
2. **First stack trace.** This is where the bad, second free happened. Frame `#0` is inside ASan's own `operator delete[]`, so skip it. The first frame of your code is `#1`: `vec::~vec()` at `main.cpp:7`, the `delete[]`. Frame `#2` is `main` at line 16, the closing brace, where destructors of locals run. `#1` and `#2` share an address because the destructor was inlined at `-O1`.
3. **Region.** `0 bytes inside of 40-byte region`: this is the exact pointer `new[]` returned, for ten `int`s.
4. **`freed by`** is the first free of that block, and **`previously allocated by`** is `vec::vec()` at line 4, called from `vec a;` on line 14.

Side by side: the block was allocated once and freed twice, both times by `~vec()` at the end of `main`. One allocation and two destructors means **two objects hold the same pointer**.

The report cannot show how `b` got that pointer, and that is the clue. `vec b = a;` calls neither `new` nor `delete`, so it never appears in any stack. It uses the copy constructor the compiler wrote for you, which copies the pointer and nothing else. When both frees come from the same destructor, suspect an accidental copy.

## The fix

A class that owns a raw pointer has to decide what copying means. Either forbid it:

```cpp
vec(const vec&) = delete;
vec& operator=(const vec&) = delete;
```

Now `vec b = a;` fails with `use of deleted function 'vec::vec(const vec&)'`, so the bug never reaches run time. Or make a real copy:

```cpp
vec(const vec& other) {
    data_ = new int[10];
    for (int i = 0; i < 10; ++i) data_[i] = other.data_[i];
}
vec& operator=(const vec&) = delete;   // assignment has the same bug
```

With the deep copy the program runs clean: no report, exit code 0.

> [!TIP]
> Better still, own no raw pointer. `std::vector<int>` copies correctly by itself, and `std::unique_ptr<int[]>` refuses to be copied.

## Other headlines you will meet

| Headline | Usually means |
| --- | --- |
| `heap-buffer-overflow`, `stack-buffer-overflow` | Read or write past the end of an array |
| `heap-use-after-free` | Used memory after freeing it. Check the `freed by` stack |
| `attempting free on address which was not malloc()-ed` | Freed something that is not the start of a heap block |
| `alloc-dealloc-mismatch` | `new[]` released with `delete`, or the reverse |
| `LeakSanitizer: detected memory leaks` | Memory never freed, reported at exit |

## Takeaways

- Run `g++ -std=c++17 -g -O1 -fsanitize=address -fno-omit-frame-pointer main.cpp -o main`, then `ASAN_OPTIONS=detect_leaks=1 ./main`.
- ASan is a check before every access, one shadow byte per 8 bytes, and a `malloc` that adds red zones and a quarantine.
- Every report says what happened, where, who freed it and who allocated it. Skip frame `#0`, which is inside ASan.
- Both frees from the same destructor means two objects share one pointer, usually through an implicit copy.