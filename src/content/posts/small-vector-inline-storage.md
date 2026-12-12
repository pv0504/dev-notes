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