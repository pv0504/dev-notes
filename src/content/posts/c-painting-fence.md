---
title: "C. Painting Fence"
description: "recurrence problem on segments of fixed length."
date: 2026-12-11
category: "Competitive Programming"
tags: ["codeforces"]
---

[Problem](https://codeforces.com/contest/448/problem/C)

Tried some cases

> - All elements are equal: The answer is min(n, h), where h is the common height.
>
> - Strictly increasing: Suppose the heights are $$h_1,h_2,\ldots,h_n$$. The answer would be the minimum of:
>
>   - Painting all planks vertically: (n).
>
>   - Painting horizontally from the bottom: $$h_1+(n-1)$$, then considering the remaining heights.
>
> - Strictly decreasing: Similar reasoning applies.

> [!OBSERVATION]
> Instead of classifying the entire array as increasing,
>
> For a segment ([l,r]), we have two choices:
>
> - Paint vertically: Paint every plank individually. This takes $$(r-l+1)$$ strokes.
>
> - Paint horizontally: Start painting from the bottom of the segment. We need at least min($$a[l...r]$$) horizontal strokes to reach the minimum-height plank.

> [!COMPLEXITY]
> **Time:** $$ {O(n^2)} $$
>
> To analyse recursive problems like this, consider two things:
>
> - How many recursive calls can happen?
> - How much work does each recursive call perform?
>
> #### Number of recursive calls
>
> Every non-empty recursive call removes at least one plank (a minimum-height plank).
>
> Since the remaining segments are disjoint, an element cannot be removed twice.
>
> Therefore:
> - At most (n) non-empty recursive calls.
> - At most (n-1) empty recursive calls.
>
> Hence, the total number of calls is at most (2n-1).
>
> #### Work per recursive call
>
> For a segment of length (k):
>
> Finding the minimum using min_element() takes (O(k)).
>
> The two while loops together take (O(k)).
>
> Therefore, each call takes (O(k)) time, excluding recursive calls.
>
> Overall complexity
>
> Consider the worst case: a strictly increasing array.
>
> The recursion repeatedly produces a segment of size one less than its parent.
>
> The total work becomes:
>
> $$ T(n)=O(n)+O(n-1)+\cdots+O(1) $$
>
> $$ T(n)=O\left(\frac{n(n+1)}{2}\right) $$
>
> Thus:
>
> $$ \boxed{O(n^2)} $$
>
> Takeaway: Do not simply multiply the maximum segment length by the number of recursive calls. Instead, calculate the sum of the work performed by every node in the recursion tree.
