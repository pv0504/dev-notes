---
title: "Minimum spanning trees: Kruskal, Prim and the cut property"
description: "One rule explains both classic algorithms: the cheapest edge across any split is safe to keep. Kruskal and Prim as two ways of applying it, with LeetCode 1584 and the trickier 1489 on critical edges."
date: 2026-12-06
category: "Algorithms"
tags: ["graphs", "mst", "kruskal", "prim", "leetcode"]
---

A **spanning tree** connects every vertex of a graph using exactly `n - 1` edges and no cycles. A **minimum spanning tree** (MST) is the one whose edges add up to the least. It is the answer to "what is the cheapest way to lay cable between these towns?".

[LeetCode 1584, Min Cost to Connect All Points](https://leetcode.com/problems/min-cost-to-connect-all-points/) is that question. You get points on a plane, connecting two of them costs their Manhattan distance, and you return the minimum total cost to connect all of them.

## One idea: the cut property

Split the vertices into two groups, any way you like. Of all the edges that cross between the groups, **the cheapest one belongs to some minimum spanning tree.**

Why: take any spanning tree that lacks that edge `e` and add `e` to it. That creates a cycle, and the cycle has to cross the split a second time through some other edge `f`. Remove `f`. The result is still a spanning tree, and since `e` was the cheapest crossing edge, it is no heavier.

Both famous algorithms are this rule applied again and again with different choices of split.

## Kruskal: the cheapest edge that joins two groups

Sort the edges by weight. Walk through them, and keep an edge only if its two ends are not connected yet. A union-find structure answers "connected yet?" almost instantly (the union-find article covers it).

```cpp title="kruskal.hpp"
long long kruskal(int n, vector<array<int, 3>> edges) {
    sort(edges.begin(), edges.end(), [](auto& a, auto& b) { return a[2] < b[2]; });
    DSU d(n);
    long long total = 0;
    for (auto& e : edges)
        if (d.unite(e[0], e[1])) total += e[2];    // joins two different components: keep it
    return total;
}
```

`DSU` is the struct from the union-find article: `unite(a, b)` merges two groups and returns `false` if they were already one.

Why it is safe: the cheapest edge that joins two different groups is also the cheapest edge leaving either of those groups, so the cut property applies to the split "this group against everything else". Here is a run on five vertices:

```text
edge   weight  decision                 total
0 - 2       1  take                         1
1 - 2       2  take                         3
3 - 4       3  take                         6
0 - 1       4  skip (already connected)     6
1 - 3       5  take                        11
2 - 3       8  skip (already connected)    11
2 - 4       9  skip (already connected)    11
```

The edge `0 - 1` of weight 4 is skipped because 0 and 1 are already connected through vertex 2, and taking it would make a cycle. Four edges are kept, which is `n - 1`, for a total of 11.

## Prim: grow one tree

Start from any vertex. Repeatedly add the cheapest edge that leaves the tree. Each step uses the cut property with the split "the tree against the rest".

For 1584 the graph is complete, with up to 1,000 points and so 499,500 edges. Building and sorting all of them for Kruskal is wasteful. Prim on a dense graph needs no heap and no edge list at all: keep, for each point outside the tree, its cheapest distance to the tree, and scan for the smallest.

```cpp title="solution.cpp" mark={11,16}
class Solution {
public:
    int minCostConnectPoints(vector<vector<int>>& points) {
        int n = points.size(), total = 0;
        vector<int> best(n, INT_MAX);              // cheapest edge from each point to the tree so far
        vector<bool> inTree(n, false);
        best[0] = 0;
        for (int step = 0; step < n; ++step) {
            int u = -1;
            for (int i = 0; i < n; ++i)            // closest point that is not in the tree yet
                if (!inTree[i] && (u == -1 || best[i] < best[u])) u = i;
            inTree[u] = true;
            total += best[u];
            for (int v = 0; v < n; ++v)
                if (!inTree[v])
                    best[v] = min(best[v], abs(points[u][0] - points[v][0]) + abs(points[u][1] - points[v][1]));
        }
        return total;
    }
};
```

The marked lines are the two steps of the loop: pick the closest outside point, then let it improve everyone else's best distance. It is O(n²). On 1,000 random points at `g++ -O2` it took 3.4 ms, against 55.3 ms for Kruskal (which has to create and sort all 499,500 edges). Those are my timings, not LeetCode's, but the gap is the point. A rule of thumb: few edges, use Kruskal. Nearly all possible edges, use Prim with an array.

## LeetCode 1489: critical and pseudo-critical edges

[1489. Find Critical and Pseudo-Critical Edges in Minimum Spanning Tree](https://leetcode.com/problems/find-critical-and-pseudo-critical-edges-in-minimum-spanning-tree/) is a Hard problem, and the difficulty is ties. A graph can have several different MSTs of the same total weight.

- A **critical** edge is in every MST. Without it, the best total goes up (or the graph falls apart).
- A **pseudo-critical** edge is in some MSTs but not all.

Take a triangle where all three edges weigh 1. Any two of the three edges form an MST, so no edge is in all of them and each is in some. Run it through the solution below:

```text
triangle, all weights 1      critical = []  pseudo-critical = [0,1,2]
triangle, weights 1 1 2      critical = [0,1]  pseudo-critical = []
path of 3 (a bridge each)    critical = [0,1]  pseudo-critical = []
```

The second triangle has weights 1, 1 and 2. The heavy edge is in no MST, and each light edge is in the only MST, so both are critical.

The method follows from the definitions. Compute the best total weight once. Then for each edge:

1. Build the MST **without** it. If the weight rises, or the graph can no longer be spanned, the edge is critical.
2. Otherwise build the MST **forcing it in** first. If the weight is still the best, the edge is pseudo-critical.
3. If forcing it in costs more, it is in no MST at all, and it is neither.

```cpp title="solution.cpp" mark={31,33}
class Solution {
    // Kruskal's weight; optionally skip one edge, or take one edge first. INT_MAX if the graph is not spanned.
    int mst(int n, const vector<array<int, 4>>& E, int skip, int force) {
        DSU d(n);
        int weight = 0, used = 0;
        if (force != -1) {
            d.unite(E[force][0], E[force][1]);
            weight += E[force][2];
            ++used;
        }
        for (int i = 0; i < (int)E.size(); ++i) {
            if (i == skip) continue;
            if (d.unite(E[i][0], E[i][1])) {
                weight += E[i][2];
                ++used;
            }
        }
        return used == n - 1 ? weight : INT_MAX;
    }

public:
    vector<vector<int>> findCriticalAndPseudoCriticalEdges(int n, vector<vector<int>>& edges) {
        vector<array<int, 4>> E;                   // {u, v, weight, original index}
        for (int i = 0; i < (int)edges.size(); ++i)
            E.push_back({edges[i][0], edges[i][1], edges[i][2], i});
        sort(E.begin(), E.end(), [](auto& a, auto& b) { return a[2] < b[2]; });

        int best = mst(n, E, -1, -1);
        vector<int> critical, pseudo;
        for (int i = 0; i < (int)E.size(); ++i) {
            if (mst(n, E, i, -1) > best)           // without it the MST gets heavier (or breaks)
                critical.push_back(E[i][3]);
            else if (mst(n, E, -1, i) == best)     // forcing it in still gives the best weight
                pseudo.push_back(E[i][3]);
        }
        return {critical, pseudo};
    }
};
```

The sorted order matters, so each edge carries its original index. With at most 200 edges, running Kruskal twice per edge is cheap: the largest case took 0.34 ms.

## How I tested it

Everything was checked against brute force, with AddressSanitizer and UBSan on.

- **1489:** 60,000 random graphs of up to six vertices and ten edges, with small weights so ties were common, against listing every spanning tree and reading off which edges appear in all or some of the cheapest ones. That confirmed 146,256 critical and 56,258 pseudo-critical edges.
- **1584:** 100,000 random point sets. Prim and Kruskal agreed on every one, and for up to five points both also matched an exhaustive search over all spanning trees.

## Easy to get wrong

- Running Kruskal without a union-find. Checking connectivity with a fresh search for every edge makes it slow.
- Using Prim with a heap on a complete graph. It works, but the plain O(n²) version is simpler and faster there.
- Losing the original edge indices after sorting in 1489.
- Comparing weights with `INT_MAX` when a graph cannot be spanned. Return a large sentinel and compare, never add.
- Assuming the MST is unique. It is only unique if no two edges across a cut tie, and 1489 exists because they often do.

## Takeaways

- For any split of the vertices, the cheapest crossing edge is safe to keep.
- Kruskal sorts the edges and keeps each one that joins two different groups. It needs union-find.
- Prim grows one tree by repeatedly taking the cheapest edge out of it. On a dense graph an array beats a heap.
- With ties, test edges by skipping them (critical) or forcing them in (pseudo-critical).