---
title: "Building a Small Vector in C++"
description: "Understand inline storage, memory alignment, std::byte, placement new, object lifetimes, and manual memory management while building a small vector from scratch."
date: 2026-12-12
category: "C++"
tags: ["c++", "memory-management", "low-level-c++"]
draft: true
---

So this is the implementation related to small vector which was used in low latency code, i.e. here $$N$$ elements live in the object itself not in heap, but beyond that it moves to heap buffer and doubles.
Low-latency code always uses this buffer actually because it always tries to avoid ``malloc``

> [!NOTE] Concepts
> - Storage is not Objects
> - what is std::lanuderer?
> - Raw heap memory
> - std::move_if_noexcept
> - Aliasing
> - Moves of inline storage cannot steal.

