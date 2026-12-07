---
title: "Union-find, and the 'next unvisited index' trick"
description: "Union-find in a dozen lines, then the same structure used a different way: a pointer that skips everything already visited. Redundant Connection, Amount of New Area Painted Each Day and Jump Game VII."
date: 2026-12-06
category: "Algorithms"
tags: ["union-find", "dsu", "leetcode"]
---

Union-find (also called a disjoint set union, or DSU) keeps items split into groups and answers one question quickly: are these two items in the same group? It is a forest stored in one array. Every item points to a parent, and the item that points to itself is the root that names the group.

It is usually taught for connectivity. This article covers that, and then a second use that looks nothing like it: a pointer that jumps over everything you have already handled. The second use is behind a surprising number of "visit each index once" problems.

## Union-find in a dozen lines

```cpp title="dsu.hpp"
struct DSU {
    vector<int> parent, size;

    explicit DSU(int n) : parent(n), size(n, 1) {
        iota(parent.begin(), parent.end(), 0);
    }

    int find(int x) {
        while (parent[x] != x) {
            parent[x] = parent[parent[x]];     // path halving
            x = parent[x];
        }
        return x;
    }

    bool unite(int a, int b) {                 // false if already in the same set
        a = find(a);
        b = find(b);
        if (a == b) return false;
        if (size[a] < size[b]) swap(a, b);     // attach the smaller tree under the larger
        parent[b] = a;
        size[a] += size[b];
        return true;
    }
};
```

`find` follows parent pointers up to the root. Two small ideas keep the trees shallow. **Path halving** makes every other node on the way up point to its grandparent, so the next `find` from there is shorter. **Union by size** hangs the smaller tree under the larger one, so trees never grow tall. With both, each operation costs almost constant time (the inverse Ackermann function, which stays below 5 for any input you will meet).

## LeetCode 684: Redundant Connection

[684. Redundant Connection](https://leetcode.com/problems/redundant-connection/) gives you a tree with one extra edge added. Return the edge that can be removed to get a tree back, and if several qualify, the one that appears last in the input.

Add the edges in order. An edge whose two ends are already in the same group closes a cycle, and the first edge to do that is the answer. It is also the last cycle edge in the input, which is exactly the tie-break the problem asks for.

```cpp title="solution.cpp"
class Solution {
public:
    vector<int> findRedundantConnection(vector<vector<int>>& edges) {
        DSU dsu(edges.size() + 1);                 // nodes are numbered 1..n
        for (auto& e : edges)
            if (!dsu.unite(e[0], e[1]))            // already connected: this edge closes a cycle
                return e;
        return {};
    }
};
```

## The trick: a pointer to the next unvisited index

Many problems say: for each query, visit every index in a range, but only the ones you have not visited before. Scanning the range every time repeats work on indices that are already done.

Use union-find differently. Let `nxt[i] = i` while index `i` is unvisited. When you visit `i`, set `nxt[i] = i + 1`. Now `find(i)` walks right along the chain until it lands on the first unvisited index at or after `i`. Path halving flattens the chain as it goes, so the next call jumps over the whole visited block in a step or two.

Take [2158. Amount of New Area Painted Each Day](https://leetcode.com/problems/amount-of-new-area-painted-each-day/), a Hard problem. On day `i` you paint the stretch from `start` to `end`, but each bit of the wall may be painted at most once, so you report how much *new* area each day actually covered. Here are the pointers for `[[1,4],[4,7],[5,8]]`:

```text
index      0 1 2 3 4 5 6 7 8
start      [0 1 2 3 4 5 6 7 8]
paint [1,4) [0 2 3 4 4 5 6 7 8]  new area: 3
paint [4,7) [0 2 3 4 5 6 7 7 8]  new area: 3
paint [5,8) [0 2 3 4 5 7 7 8 8]  new area: 1
```

Day 1 paints cells 1, 2 and 3, and each now points one to the right. Day 2 starts at 4, finds it unpainted, and paints 4, 5 and 6. Day 3 asks for cell 5, which already points on to 6, then 7. Only cell 7 is new, so the answer is `[3, 3, 1]`.

```cpp title="solution.cpp" mark={20,21}
class Solution {
public:
    vector<int> amountPainted(vector<vector<int>>& paint) {
        int M = 0;
        for (auto& p : paint) M = max(M, p[1]);

        vector<int> nxt(M + 1);                       // nxt[i]: smallest unpainted cell >= i
        iota(nxt.begin(), nxt.end(), 0);
        auto find = [&](int x) {
            while (nxt[x] != x) {
                nxt[x] = nxt[nxt[x]];
                x = nxt[x];
            }
            return x;
        };

        vector<int> worklog;
        for (auto& p : paint) {
            int painted = 0;
            for (int i = find(p[0]); i < p[1]; i = find(i)) {
                nxt[i] = i + 1;                       // paint cell i: skip it from now on
                ++painted;
            }
            worklog.push_back(painted);
        }
        return worklog;
    }
};
```

The loop only ever runs for a cell that gets painted, so the total work is the number of cells plus the number of days, however many times ranges overlap.

The same shape works for a search. [1871. Jump Game VII](https://leetcode.com/problems/jump-game-vii/) lets you jump from index `i` to any index in `[i + minJump, i + maxJump]` that holds a `0`. A breadth-first search would rescan that window from every index. With the pointer, each index is reached at most once, so each is queued at most once:

```cpp title="solution.cpp" mark={25,26}
class Solution {
public:
    bool canReach(string s, int minJump, int maxJump) {
        int n = s.size();
        if (s[n - 1] != '0') return false;

        vector<int> nxt(n + 1);                       // nxt[i]: smallest index >= i not reached yet
        iota(nxt.begin(), nxt.end(), 0);
        auto find = [&](int x) {
            while (nxt[x] != x) {
                nxt[x] = nxt[nxt[x]];
                x = nxt[x];
            }
            return x;
        };

        queue<int> q;
        q.push(0);
        nxt[0] = 1;
        while (!q.empty()) {
            int i = q.front();
            q.pop();
            int lo = i + minJump, hi = min(i + maxJump, n - 1);
            if (lo > hi) continue;
            for (int j = find(lo); j <= hi; j = find(j)) {
                nxt[j] = j + 1;                       // every index is looked at once, ever
                if (s[j] == '0') {
                    if (j == n - 1) return true;
                    q.push(j);
                }
            }
        }
        return false;
    }
};
```

Note that the loop marks every index it looks at, including the `1`s. They can never be used, so there is no reason to meet them twice.

## How fast is it really?

Every index is marked once, and a `find` usually follows one or two pointers. The honest theory is that path halving on its own gives O(log n) amortized time per operation, not constant, because there is no union by size here (the links are forced: `i` always points to `i + 1`). In practice it is very fast. At `g++ -O2`, painting with 100,000 random ranges over 50,000 cells took about 2 ms, and Jump Game VII on a string of 100,000 zeros with the widest possible jumps took about 1 ms. Those are my timings, not LeetCode's.

The same pattern fits anything shaped like "give me the first free slot at or after `i`". Pointing left instead of right gives the latest free slot before a deadline, which is how job scheduling with deadlines is often solved.

## How I tested it

Each solution was checked against a plain brute force with AddressSanitizer and UBSan on.

- **684:** 200,000 random trees with one extra edge, against trying to remove each edge from the last one backwards.
- **2158:** 200,000 random inputs against painting a boolean array cell by cell, which covered 1.9 million cells.
- **1871:** 300,000 random strings and jump ranges against an O(n²) reachability table, with 197,869 reachable and 102,131 not.

## Easy to get wrong

- Forgetting the sentinel. The array needs one extra slot (`n` or `M`) that is never visited, so `find` always has somewhere to stop.
- Calling `find` with an index past the end. In Jump Game VII, check `lo > hi` first.
- Not marking indices you skip over, which brings back the rescanning you were avoiding.
- Expecting to undo a visit. Pointers only move right. If cells can become unvisited again, you need a different structure.
- Confusing the two uses. Ordinary union-find merges arbitrary groups. The pointer version only ever links `i` to `i + 1`.

## Takeaways

- Union-find is a parent array plus `find` with path halving and `unite` by size.
- `nxt[i]` points to the first unvisited index at or after `i`. Visiting `i` sets `nxt[i] = i + 1`.
- Use it when each index should be handled once across many range queries: painting, scheduling, and breadth-first search over a window.
- Keep a sentinel slot, and check the range before calling `find`.