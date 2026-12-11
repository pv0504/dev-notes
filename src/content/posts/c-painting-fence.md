---
title: "C. Painting Fence"
description: "recurrence problem on segments of fixed length."
date: 2026-12-11
category: "codeforces"
tags: []
draft: true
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
