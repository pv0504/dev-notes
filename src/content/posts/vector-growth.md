---
title: "How std::vector grows, and when your iterators die"
description: "Capacity vs size, geometric growth, the exact rules for iterator invalidation, and why reserve() is the cheapest optimisation you'll ever write."
date: 2026-11-25
category: "Standard Library"
tags: ["containers", "iterators", "performance"]
---

`std::vector` stores its elements in one contiguous heap block. When that block is full and you add another element, the vector allocates a bigger block, moves everything over, and frees the old one. Almost every `vector` surprise follows from that one fact.

## size vs capacity

- `size()` is the number of elements you stored.
- `capacity()` is how many fit before the next reallocation.

```cpp title="growth.cpp"
#include <vector>
#include <iostream>

int main() {
    std::vector<int> v;
    std::size_t last = v.capacity();
    for (int i = 0; i < 100; ++i) {
        v.push_back(i);
        if (v.capacity() != last) {
            std::cout << "size " << v.size() << " -> capacity " << v.capacity() << '\n';
            last = v.capacity();
        }
    }
}
```

```bash
g++ -std=c++20 -O2 growth.cpp -o growth && ./growth
```

With libstdc++ (GCC) capacity doubles each time:

```text
size 1 -> capacity 1
size 2 -> capacity 2
size 3 -> capacity 4
size 5 -> capacity 8
size 9 -> capacity 16
size 17 -> capacity 32
size 33 -> capacity 64
size 65 -> capacity 128
```

MSVC grows by 1.5x instead. The standard does not fix the factor, it only requires amortised constant time `push_back`, which any geometric growth gives you.

> [!NOTE]
> Why geometric? With growth factor *k*, the total number of element moves over *n* insertions is bounded by about *n / (k − 1)*, so each `push_back` costs O(1) on average. Growing by a fixed amount would make it O(n).

## Iterator invalidation rules

This is the part worth memorising.

| Operation | What is invalidated |
| --- | --- |
| `push_back` / `emplace_back`, no reallocation | only `end()` |
| `push_back` / `emplace_back`, with reallocation | **everything**: all iterators, pointers and references |
| `insert` / `emplace` at position *p* | if reallocated: everything. Otherwise: *p* and everything after it |
| `erase` at position *p* | *p* and everything after it, including `end()` |
| `reserve(n)` with `n > capacity()` | everything |
| `clear()` | everything |

## The bug

```cpp
std::vector<int> v = {1, 2, 3};
int& first = v[0];
v.push_back(4);          // may reallocate
std::cout << first;      // undefined behaviour if it did
```

It often works in testing because the vector happened to have spare capacity, and then crashes in production. AddressSanitizer catches it as a `heap-use-after-free`.

> [!CAUTION]
> Modifying a vector while iterating over it with a range-based `for` is the most common form of this bug. If the loop body can `push_back` into the same vector, iterate by index instead.

## Erasing while iterating

`erase` returns an iterator to the element after the removed one. Use it, or better, use the erase-remove idiom which C++20 wrapped up as `std::erase_if`.

```cpp
// Manual loop: use erase's return value
for (auto it = v.begin(); it != v.end(); ) {
    if (*it % 2 == 0) it = v.erase(it);
    else ++it;
}

// C++20: one line, and O(n) instead of O(n²)
std::erase_if(v, [](int x) { return x % 2 == 0; });
```

## reserve() when you know the size

If you know roughly how many elements you will add, reserve up front. One allocation instead of about log₂(n), and no element moves at all.

```cpp
std::vector<Point> pts;
pts.reserve(input.size());
for (const auto& line : input) {
    pts.push_back(parse(line));
}
```

> [!TIP]
> `shrink_to_fit()` is a non-binding request to drop unused capacity. Implementations do honour it, but call it only when memory really matters, since it reallocates.

## Takeaways

- Capacity grows geometrically, so `push_back` is amortised O(1).
- Any reallocation invalidates every iterator, pointer and reference into the vector.
- `erase` invalidates from the erased position onward. Use its return value, or `std::erase_if`.
- `reserve()` is a cheap and effective optimisation when the size is known.
