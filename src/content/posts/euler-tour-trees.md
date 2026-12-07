---
title: "Euler tour: turning subtrees into ranges"
description: "Number the vertices of a tree in DFS order and every subtree becomes a contiguous interval. That one fact gives constant-time ancestor checks and subtree sums with a Fenwick tree, and it solves LeetCode 2322."
date: 2026-12-06
category: "Algorithms"
tags: ["trees", "euler-tour", "fenwick-tree", "leetcode"]
---

Walk around a tree the way you would trace its outline with a finger: go down into a child, finish everything below it, come back up, then go to the next child. Write down a vertex when you first arrive at it and another when you leave it. That walk is an **Euler tour**, and the two timestamps it produces turn tree questions into array questions.

The idea is small. Give every vertex `tin[v]`, the time you enter it, and `tout[v]`, the time you leave it. Then **the vertices of `v`'s subtree are exactly the ones entered between those two times**.

## What the tour looks like

Here is a six-vertex tree with parents `[-1, 0, 0, 1, 1, 2]`, so vertex 0 is the root with children 1 and 2, vertex 1 has children 3 and 4, and vertex 2 has child 5:

```text
vertex  tin  tout  subtree = order[tin..tout)
     0    0     6  [0 1 3 4 2 5]
     1    1     4  [1 3 4]
     2    4     6  [2 5]
     3    2     3  [3]
     4    3     4  [4]
     5    5     6  [5]

full walk (11 entries = 2n-1): 0 1 3 1 4 1 0 2 5 2 0
```

Listing the vertices in the order they were entered gives `order = [0 1 3 4 2 5]`. Look at the right-hand column. Every subtree is a contiguous piece of that list: vertex 1's subtree is `[1 3 4]`, the slice from time 1 up to (but not including) time 4. That is not luck. A DFS finishes everything below a vertex before it leaves, so its subtree cannot be interleaved with anything else.

The last line is the full walk, the one that also writes the vertex down on every return. It has `2n - 1` entries. I checked on 20,000 random trees that it uses every edge exactly once in each direction. That makes it an Eulerian circuit of the tree with each edge doubled, the same object as in the article on Eulerian paths.

## Two consequences

**A subtree is a range.** With positions numbered by `tin`, the subtree of `v` is positions `tin[v]` up to `tout[v] - 1`. Any array structure for ranges now works on trees: prefix sums, a Fenwick tree, a segment tree.

**Ancestor checks are interval checks.** `a` is an ancestor of `b` exactly when `b` was entered while `a` was still open, which is `tin[a] <= tin[b] < tout[a]`. That is constant time, with no walking up the tree.

```cpp title="euler_tour.hpp" mark={18,22,29}
struct EulerTour {
    vector<int> tin, tout, order, parent;         // order[t] = the vertex discovered at time t

    explicit EulerTour(const vector<vector<int>>& adj, int root = 0) {
        int n = adj.size(), timer = 0;
        tin.assign(n, 0);
        tout.assign(n, 0);
        parent.assign(n, -1);
        vector<int> idx(n, 0), stack = {root};
        tin[root] = timer++;
        order.push_back(root);
        while (!stack.empty()) {
            int u = stack.back();
            if (idx[u] < (int)adj[u].size()) {
                int v = adj[u][idx[u]++];
                if (v == parent[u]) continue;
                parent[v] = u;
                tin[v] = timer++;                 // entering v
                order.push_back(v);
                stack.push_back(v);
            } else {
                tout[u] = timer;                  // leaving u: its subtree is order[tin[u] .. tout[u])
                stack.pop_back();
            }
        }
    }

    bool isAncestor(int a, int b) const {         // is a an ancestor of b (or a == b)?
        return tin[a] <= tin[b] && tin[b] < tout[a];
    }
};
```

The marked lines are the three that matter. `tout[u]` is set when the vertex is finished, so the interval is half-open: `tin[u]` is in it and `tout[u]` is not. The stack is explicit, so a path of 100,000 vertices is fine: building the tour for one took 3.1 ms at `g++ -O2`.

## Subtree sums with updates

Suppose every vertex holds a number, numbers change one at a time, and you need the sum over a vertex's whole subtree. Put each value at position `tin[v]` in a Fenwick tree:

```cpp title="fenwick.hpp"
struct Fenwick {                                  // prefix sums with point updates
    vector<long long> t;
    explicit Fenwick(int n) : t(n + 1, 0) {}
    void add(int i, long long delta) {
        for (++i; i < (int)t.size(); i += i & -i) t[i] += delta;
    }
    long long prefix(int i) const {               // sum of positions [0, i)
        long long s = 0;
        for (; i > 0; i -= i & -i) s += t[i];
        return s;
    }
    long long range(int l, int r) const { return prefix(r) - prefix(l); }
};
```

```cpp
Fenwick fw(n);
fw.add(et.tin[v], delta);                        // the number at v changes by delta
long long s = fw.range(et.tin[v], et.tout[v]);   // sum over v's whole subtree
```

Both calls are O(log n). I checked 600,000 random updates and queries against summing each subtree the slow way.

## LeetCode 2322: Minimum Score After Removals on a Tree

[2322. Minimum Score After Removals on a Tree](https://leetcode.com/problems/minimum-score-after-removals-on-a-tree/) is a Hard problem. Each vertex of a tree holds a number. You remove two different edges, which leaves three components. Take the XOR of the numbers in each component. The score is the largest of the three XORs minus the smallest, and you return the smallest score over all pairs of edges.

Three things make it quick to evaluate one pair:

1. **Name an edge by its lower end.** Root the tree at 0. Every edge joins a vertex to its parent, so edge `x` means "the edge above `x`", and the pairs are all `x < y` over non-root vertices.
2. **Precompute `sub[v]`,** the XOR of everything in `v`'s subtree. The tour order gives it directly: process vertices from last-entered to first-entered, and XOR each into its parent.
3. **Ask how the two edges relate.** If `y` is below `x`, the three pieces are `sub[y]`, `sub[x] ^ sub[y]` and everything outside `x`, which is `total ^ sub[x]`. If they are on separate branches, the pieces are `sub[x]`, `sub[y]` and the rest. That decision is the ancestor check.

```cpp title="solution.cpp" mark={22,24,26}
class Solution {
public:
    int minimumScore(vector<int>& nums, vector<vector<int>>& edges) {
        int n = nums.size();
        vector<vector<int>> adj(n);
        for (auto& e : edges) {
            adj[e[0]].push_back(e[1]);
            adj[e[1]].push_back(e[0]);
        }
        EulerTour et(adj);

        vector<int> sub(nums.begin(), nums.end());          // sub[v] = XOR of v's subtree
        for (int t = n - 1; t >= 1; --t) {                  // later in the tour = deeper: children come first
            int v = et.order[t];
            sub[et.parent[v]] ^= sub[v];
        }

        int total = sub[0], best = INT_MAX;
        for (int x = 1; x < n; ++x)                         // an edge is named by its lower endpoint
            for (int y = x + 1; y < n; ++y) {
                int a, b, c;
                if (et.isAncestor(x, y)) {                  // y hangs below x
                    a = sub[y]; b = sub[x] ^ sub[y]; c = total ^ sub[x];
                } else if (et.isAncestor(y, x)) {           // x hangs below y
                    a = sub[x]; b = sub[y] ^ sub[x]; c = total ^ sub[y];
                } else {                                    // separate branches
                    a = sub[x]; b = sub[y]; c = total ^ sub[x] ^ sub[y];
                }
                best = min(best, max({a, b, c}) - min({a, b, c}));
            }
        return best;
    }
};
```

There are at most 1,000 vertices, so about 500,000 pairs, each a constant amount of work. The largest case took 5.8 ms at `-O2` on my machine, which is my timing, not LeetCode's.

## The tour also answers LCA

The full walk of `2n - 1` entries gives another classic. The lowest common ancestor of `a` and `b` is the shallowest vertex that appears between their first occurrences in the walk. A range-minimum structure over the depths answers that in constant time after preparation. The article on binary lifting gives the other way to get the LCA, which needs no tour.

## How I tested it

Everything was checked against slow versions that share no code, with AddressSanitizer and UBSan on, on random trees, paths, stars and heap-shaped trees.

- **Subtree ranges:** 408,230 subtree checks, comparing the slice `order[tin..tout)` with the real subtree.
- **Ancestor test:** 10,986,940 pairs against walking up the parents.
- **Fenwick:** 600,000 updates and subtree queries against summing the subtree by hand.
- **The walk:** 20,000 trees, confirming it has `2n - 1` entries and crosses every edge once in each direction.
- **2322:** 40,000 random trees against removing every pair of edges and measuring the three components directly.

## Easy to get wrong

- Treating `tout` as inclusive. Be consistent: here the range is `[tin, tout)`.
- Indexing the Fenwick tree by the vertex number instead of `tin[v]`.
- Recursing 100,000 deep. Use an explicit stack.
- Reusing the numbering after changing the root. `tin` and `tout` belong to one particular root.
- Forgetting that a vertex counts as its own ancestor in `isAncestor(a, a)`.

## Takeaways

- Enter and leave each vertex once, recording `tin` and `tout`. A subtree is the half-open range `[tin[v], tout[v])`.
- Ancestor checks become `tin[a] <= tin[b] < tout[a]`.
- Put vertex values at position `tin[v]` and a Fenwick tree gives subtree sums with updates.
- The full walk uses every edge once each way, which is why it is called an Euler tour.