---
title: "Building a Small Vector in C++"
description: "Understand inline storage, memory alignment, std::byte, placement new, object lifetimes, and manual memory management while building a small vector from scratch."
date: 2026-12-12
category: "C++"
tags: ["c++", "memory-management", "low-level-c++"]
draft: true
---

A `SmallVec<T, N>` is a vector-like container that stores its first `N` elements inside the object itself instead of allocating memory on the heap.

When it needs more than `N` elements, it moves to heap memory and typically doubles its capacity.

This helps reduce heap allocations and can improve performance in low-latency applications.

> [!NOTE] Concepts
>
> - **Storage Is Not Objects**
>   - Allocating memory doesn't automatically create objects. We construct objects inside that memory when needed.
>
> - **What Is `std::launder`?**
>   - It helps obtain a valid pointer to an existing object in certain situations involving reused memory.
>
> - **Raw Heap Memory**
>   - Understanding how to allocate memory on the heap and construct objects inside it.
>
> - **`std::move_if_noexcept`**
>   - Decides whether to move or copy an object based on whether its move constructor can throw.
>
> - **Aliasing**
>   - When two pointers or references refer to the same object or memory.
>
> - **Moving Inline Storage Cannot Steal**
>   - Inline storage belongs to the original object. When moving, we must construct the elements in the destination's own storage.


```cpp mark={2,7}
private:
    T* inline_ptr() noexcept { return std::launder(reinterpret_cast<T*>(storage_)); }
    const T* inline_ptr() const noexcept { return std::launder(reinterpret_cast<const T*>(storage_)); }

    // Raw, correctly aligned bytes for N objects. No T is constructed here
    // until you placement-new one.
    alignas(T) std::byte storage_[N * sizeof(T)];
    T* data_;
    std::size_t size_ = 0;
    std::size_t cap_;
```

1. so here general whenever new is there , it first allocates the memory and then creates  the object in that memory, but here in the line7 you are creating a variable named storage_ and also ensuring that it alignas(T) so that exactly T bytes a particular element is being started.
2. - **The problem:** At construction time, storage_ is just raw byte storage. No T object exists there yet.
   - std::launder does not create an object. It expects an appropriate object to already exist at that address.
   - What should you do?

Remember: reinterpret_cast gives you a pointer representation; placement new creates the object; std::launder helps obtain a usable pointer in certain object-reuse situations.

> [!IMPORTANT]
> reinterpret_cast gives you a pointer representation.
> placement new creates the object.
> std::launder helps obtain a usable pointer in certain object-reuse situations.

> [!DETAILS]
> #### What is the syntax of creating an object of type T in that raw memory
>
> ```cpp
> new (static_cast<void*>(data_  size_) T(args...)
> ```
> #### Why you are converting into ```void*```
> So, in C++, you convert a pointer to void* when you want to say, "just treat this as raw memory, without any type." That's exactly what placement new wants: a void* pointing to the raw memory. That's why you see this pattern: static_cast to void*, then placement new constructs your T object in that address.

```cpp
SmallVec(SmallVec&& o) noexcept(std::is_nothrow_move_constructible_v<T>) 
    : SmallVec() {}      
```
It is a move constructor.

- noexcept(std::is_nothrow_move_constructible_v<T>) means this constructor is marked noexcept when moving a T is guaranteed not to throw.
- SmallVec() calls this class’s default constructor first, so the new object starts empty with its inline storage set up.


### Question: how to check whether SmallVec is currently using its internal inline storage or heap memory?

```cpp
bool is_inline() const noexcept {
    return data_ == inline_ptr();
}
```
it is because ``inline_ptr()`` gives you the address of the SmallVec's internal storage.