---
title: "I Built an Object Pool in C++: What Broke and What I Learned"
description: "Build a fixed-capacity object pool in C++ with placement new and an intrusive free list, and learn why trading systems avoid malloc on the hot path."
date: 2026-12-16
category: "C++"
tags: ["object-pool"]
draft: true
---

## What is the problem with `new`?

`new Order()` does two jobs: it finds memory, then constructs an object there.

Finding memory is usually quick. Occasionally it has to wait for a lock or ask the operating system for more memory, and that one call takes far longer than normal.

Those rare slow calls are called tail latency. A trading system cares about them because a slow call may
land exactly when an important order arrives.


## 2. The Idea: Allocate All Memory at the Start

Think of an object pool as a **car park with a fixed number of parking spaces**.


| Car Park | Object Pool |
|---|---|
| Build the car park | The pool's constructor allocates all the memory |
| One parking space | One **slot**, large enough to hold one `T` |
| A car parks | `create()` constructs a `T` in a free slot |
| A car leaves | `destroy()` destroys the `T` and frees the slot |
| Car park is full | `create()` returns `nullptr` |

**Key idea:** All the memory is allocated upfront. Creating and destroying objects only involves managing the available slots, rather than repeatedly allocating and deallocating memory from the heap.

## 3. Memory and Objects Are Different Things

This is the most important concept to understand when working with an object pool.

**Memory is just bytes. An object exists only after its constructor runs in those bytes.**

Normally, `new` and `delete` handle both memory allocation and object construction/destruction. However, an object pool handles these operations separately.

| Step | What you write |
|---|---|
| 1. Get raw memory | `::operator new(bytes)` |
| 2. Construct an object in it | `::new (address) T(...)` — called **placement new** |
| 3. End the object's lifetime, keep the memory | `p->~T()` |
| 4. Give the memory back | `::operator delete(memory)` |

### Example

```cpp
void* memory = ::operator new(sizeof(std::string)); // bytes only

auto* s = ::new (memory) std::string("first");      // object begins
s->~basic_string();                                 // object ends, bytes remain

auto* t = ::new (memory) std::string("second");     // same bytes, new object
t->~basic_string();

::operator delete(memory);                         // bytes returned
```

### Key Takeaway

There are two separate lifetimes to manage:

1. **Memory lifetime:** The period during which the allocated bytes exist.
2. **Object lifetime:** The period between construction and destruction of an object in those bytes.

This separation is what makes object pools possible: we can destroy an object and reuse its memory for another object without allocating fresh memory each time.


## Alignment: not every address is allowed

Every type in C++ has an **alignment**, and its objects must be placed at an address that is a multiple of it. If `alignof(T)` is 8, then addresses 0, 8 and 16 are fine, but 5 is not. Breaking this rule is undefined behaviour.

### Why does it exist? 
The CPU reads memory in chunks, and a cache line is typically 64 bytes. An aligned int always sits inside one chunk. A misaligned one can straddle two, which may be slower, and some CPUs fault on it. In C++ it's undefined behaviour either way, so even if it seems to work, you can't rely on it.

Plain `operator new` only guarantees a default alignment, usually 16. If a type needs more, we have to ask for it:

```cpp
struct alignas(64) Wide { char data[64]; };

// memory for 10 objects, starting at a multiple of 64
void* m = ::operator new(10 * sizeof(Wide), std::align_val_t{alignof(Wide)});

// free it with the same alignment
::operator delete(m, std::align_val_t{alignof(Wide)});
```


Our pool can hold any type, so it always passes the alignment explicitly. That way, it works for a simple `int` as well as a 64-byte aligned struct.

## what is the datastructure used for representing Slot?

it is union, since in struct the objects sits side by side, where members of union share the same bytes, so only one is in use at a time.

Slot uses this trick. A slot is either free or occupied not both.
1. free :- the byte holds pointer to next free slot
2. occupied :- the byte holds T

the point is here, union does not remember which one it is. so our code has to know this somehow, and also raw bytes are used instead of T member so union never constructs or destroys a T by itself.

## how to find free slot internally : free list.

so all free_ pointers would form a linked list. free_ points to the first slot and every slot points to next free_ slot, and this is intrusive because links live inside the slots, so they need no extra money.

![image](/uploads/image-3.png)
