---
title: "Object Pools in C++: Reusing Memory Without new"
description: "Build a fixed-capacity object pool in C++ using placement new and an intrusive free list, and see why reusing memory beats calling malloc over and over."
date: 2026-12-16
category: "C++"
tags: ["hft", "low-latency", "memory-management"]
---

## What is the problem with `new`?

`new Order()` does two jobs: it finds memory, then constructs an object there.

Finding memory is usually quick. Occasionally it has to wait for a lock or ask the operating system for more memory, and that one call takes far longer than normal.

Those rare slow calls are called tail latency. Programs that must respond in time, such as games, audio software and network servers, care about the slowest call, not the average one.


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

## What must happen first in `create()`?

The link and the object share the same bytes, so constructing a `T` overwrites `next`. That means we must read `next` first:

1. Take the slot that `free_` points to.
2. Move `free_` to that slot's `next`.
3. Construct the `T` in the slot.

If we constructed first, `next` would be lost, and so would the rest of the free list.

## What must happen first in `destroy()`?

Here it is the other way round, because writing `next` overwrites the `T`:

1. Run the destructor, `~T()`.
2. Set the slot's `next` to the current `free_`.
3. Point `free_` at this slot.

If we wrote `next` first, the destructor would run on a corrupted object.

## how does returning of a object is done.

If you call `create()`, you must remember to call `destroy()`. 
Forget, and that slot stays occupied until the pool dies. A smart pointer fixes this by doing the cleanup when it goes out of scope.

But <mark>UniquePtr normally cleans up with delete p</mark>, which tries to free the memory. Here the <mark>memory belongs to the pool</mark>, so we want <mark>pool->destroy(p) instead.</mark> A custom deleter is how you tell UniquePtr to do that:

```cpp note="5|This only destroys the object, but memory is not deallocated."
struct Deleter {
    ObjectPool* pool = nullptr;
    Deleter(ObjectPool* p) : pool(p) {}
    void operator()(T* p) const noexcept {
        if(pool) pool->destroy(p); 
      } 
};
using Ptr = UniquePtr<T, Deleter>;
```

## what is wrong in this constructor?

```cpp mark={3}
    explicit ObjectPool(std::size_t capacity) : cap_(capacity) {
        slots_ = static_cast<Slot*>(::operator new(cap_ * sizeof(Slot), std::align_val_t(alignof(Slot))));
        live_ = new bool[cap_]; 
        for(std::size_t i = 0; i < cap_; ++i){
            live_[i] = false;
            slots_[i].next = (i + 1 < cap_) ? &slots_[i + 1] : nullptr;
        }
        free_ = cap_ ? slots_ : nullptr;
    }
```

**Possible leak in the constructor.** If <mark>new bool[cap_] throws</mark>, slots_ is never freed, because <mark>the destructor doesn’t run for a half-built object</mark>. The easiest fix is to <mark>allocate live_ first</mark>, then free it if the slots_ allocation throws:

```cpp
live_ = new bool[cap_]{};    // {} sets all to false
try {
    slots_ = static_cast<Slot*>(::operator new(
        cap_ * sizeof(Slot), std::align_val_t(alignof(Slot))));
} catch (...) {
    delete[] live_;
    throw;
}
```


## CODE

```cpp
#pragma once
#include <cstddef>
#include <memory>
#include <new>
#include <type_traits>
#include <utility>
#include "unique_ptr.hpp" // your milestone 02

namespace hft {


template <class T>
class ObjectPool {
    union Slot {
        Slot* next;                               
        alignas(T) std::byte storage[sizeof(T)];   
    };

public:
    explicit ObjectPool(std::size_t capacity) : cap_(capacity) {
        live_ = new bool[cap_]{};    // {} sets all to false
        try {
            slots_ = static_cast<Slot*>(::operator new(cap_ * sizeof(Slot), std::align_val_t(alignof(Slot))));
            for (std::size_t i = 0; i < cap_; ++i) {
                slots_[i].next = (i + 1 < cap_) ? &slots_[i + 1] : nullptr;
            }
        } catch (...) {
            delete[] live_;
            throw;
        }
        free_ = cap_ ? slots_ : nullptr;
    }

    ObjectPool(const ObjectPool&) = delete;
    ObjectPool& operator=(const ObjectPool&) = delete;
    ObjectPool(ObjectPool&&) = delete;
    ObjectPool& operator=(ObjectPool&&) = delete;

    ~ObjectPool() {
        for(std::size_t i = 0; i < cap_; ++i){
            if(live_[i]){
                T* obj = reinterpret_cast<T*>(slots_[i].storage);
                obj->~T();
            }
        }
        ::operator delete(slots_, std::align_val_t(alignof(Slot)));
        delete[] live_;
    }

    template <class... Args>
    T* create(Args&&... args) {
        if(!free_) return nullptr;
        ++in_use_;
        Slot* slot = free_;
        free_ = slot->next;
        std::size_t index = slot - slots_;
        try{
            T* obj = ::new (static_cast<void*>(slot->storage)) T(std::forward<Args>(args)...);
            live_[index] = true;
            return obj;
        } catch(...) {
            live_[index] = false;
            slot->next = free_;
            free_ = slot;
            --in_use_;
            throw;
        }
    }

    void destroy(T* p) noexcept {
        if (!p) return;
        Slot* slot = reinterpret_cast<Slot*>(p);
        std::size_t i = static_cast<std::size_t>(slot - slots_);
        if (!live_[i]) return;   // already destroyed
        p->~T();
        live_[i] = false;
        slot->next = free_;
        free_ = slot;
        --in_use_;
    }

    // true if p points at a slot of this pool
    bool owns(const T* p) const noexcept {
        auto addr  = reinterpret_cast<std::uintptr_t>(p);
        auto begin = reinterpret_cast<std::uintptr_t>(slots_);
        return addr >= begin && addr < begin + cap_ * sizeof(Slot)
            && (addr - begin) % sizeof(Slot) == 0;
    }

    // RAII handle: returns the object to the pool when it goes out of scope.
    struct Deleter {
        ObjectPool* pool = nullptr;
        Deleter(ObjectPool* p) : pool(p) {}
        void operator()(T* p) const noexcept {
            if(pool) pool->destroy(p); 
        } 
    };
    using Ptr = UniquePtr<T, Deleter>;

    template <class... Args>
    Ptr make(Args&&... args) {
        T* obj = create(std::forward<Args>(args)...);
        return Ptr(obj, Deleter(this));
    }

    std::size_t capacity() const noexcept { return cap_; }
    std::size_t in_use() const noexcept { return in_use_; }
    std::size_t available() const noexcept { return cap_ - in_use_; }

private:
    Slot* slots_ = nullptr;
    bool* live_ = nullptr;   // live_[i] == true while slot i holds a T
    Slot* free_ = nullptr;   // head of the free list
    std::size_t cap_ = 0;
    std::size_t in_use_ = 0;
};

} // namespace hft
```
