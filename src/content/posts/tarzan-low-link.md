---
title: "Tarjan's low-link idea: bridges, articulation points and strongly connected components"
description: "One DFS and one extra number per vertex answers three classic questions: which edges and which vertices break a graph apart, and which vertices can reach each other. Worked through on LeetCode 1192 and 1568."
date: 2026-12-06
category: "Algorithms"
tags: ["graphs", "tarjan", "bridges", "scc", "leetcode"]
---

[LeetCode 1192, Critical Connections in a Network](https://leetcode.com/problems/critical-connections-in-a-network/) is a Hard problem about servers joined by connections. A connection is critical if removing it leaves some server unable to reach another. In graph terms, you are asked for the **bridges**.

Removing each edge and re-checking connectivity costs O(E · (V + E)), which is hopeless with 100,000 servers and 100,000 connections. In the early 1970s Robert Tarjan showed that one depth-first search and one extra number per vertex are enough. That number, the low-link value, also answers two more questions: which vertices are articulation points, and which vertices are strongly connected.

## Two numbers per vertex

Run a DFS and give every vertex a discovery time, `disc[v]`: 1 for the first vertex visited, 2 for the next, and so on. The second number, `low[v]`, answers a question about the DFS tree: **how high can the subtree under v climb back up?** More exactly, `low[v]` is the smallest discovery time you can reach from `v`'s subtree by walking down tree edges and then taking at most one back edge.

In an undirected graph every edge that is not a tree edge joins a vertex to one of its ancestors. These are back edges, and there are no edges between sibling branches. That is what makes the climbing question meaningful.

## Bridges: low[v] > disc[u]

Take a tree edge from `u` down to its child `v`. If anything in `v`'s subtree has a back edge to `u` or above, then `low[v] <= disc[u]` and the subtree has a second way home. If not, **that one edge is the only road between the subtree and the rest of the graph**, so `low[v] > disc[u]`, and the edge is a bridge.

Example 1 from the problem has four servers and connections `[[0,1],[1,2],[2,0],[1,3]]`:

```text
vertex  disc  low
     0     1    1
     1     2    1
     2     3    1
     3     4    4
bridge: [1,3]
```

Vertices 0, 1 and 2 form a triangle, so all three have `low = 1`. Vertex 3 hangs off vertex 1 with no way up, so `low[3] = 4`, which is greater than `disc[1] = 2`, and `[1,3]` is a bridge. The edge `[1,2]` is not, because `low[2] = 1`.

## The code

The recursive form is the whole idea:

```cpp
void dfs(int u, int parent) {
    disc[u] = low[u] = ++timer;
    for (int v : adj[u]) {
        if (v == parent) continue;           // safe: no repeated connections
        if (disc[v]) {                       // back edge: v is an ancestor of u
            low[u] = min(low[u], disc[v]);
        } else {                             // tree edge
            dfs(v, u);
            low[u] = min(low[u], low[v]);
            if (low[v] > disc[u])            // v's side cannot climb above u
                bridges.push_back({u, v});
        }
    }
}
```

For the submission I use an explicit stack, for a practical reason. On my machine the recursive version crashes with a segmentation fault on a path of 100,000 vertices (default 8 MB stack, `g++ -O2`), and problem 1192 allows exactly that size. With the stack limit raised to 256 MB it runs fine. The version below does the same work with a stack of its own.

```cpp title="solution.cpp" mark={22,32-34}
class Solution {
public:
    vector<vector<int>> criticalConnections(int n, vector<vector<int>>& connections) {
        vector<vector<int>> adj(n);
        for (auto& c : connections) {
            adj[c[0]].push_back(c[1]);
            adj[c[1]].push_back(c[0]);
        }

        vector<int> disc(n, 0), low(n, 0), parent(n, -1), idx(n, 0);
        vector<vector<int>> bridges;
        int timer = 0;

        vector<int> stack = {0};
        disc[0] = low[0] = ++timer;
        while (!stack.empty()) {
            int u = stack.back();
            if (idx[u] < (int)adj[u].size()) {
                int v = adj[u][idx[u]++];            // next neighbour of u
                if (v == parent[u]) continue;
                if (disc[v]) {                       // back edge
                    low[u] = min(low[u], disc[v]);
                } else {                             // tree edge: go deeper
                    parent[v] = u;
                    disc[v] = low[v] = ++timer;
                    stack.push_back(v);
                }
            } else {                                 // u is finished
                stack.pop_back();
                if (stack.empty()) break;
                int p = stack.back();                // p == parent[u]
                low[p] = min(low[p], low[u]);
                if (low[u] > disc[p])
                    bridges.push_back({p, u});
            }
        }
        return bridges;
    }
};
```

`idx[u]` remembers which neighbour of `u` to try next, so the loop can go deeper and come back. When `u` finishes, its `low` is folded into its parent's and the bridge test runs, the same lines the recursion runs after each call returns.

## Articulation points: low[v] >= disc[u]

An **articulation point** is a vertex whose removal splits the graph. The test is the bridge test with one character changed. For a non-root vertex `u` with a child `v`, it is an articulation point when `low[v] >= disc[u]`. This time reaching `u` itself is not good enough: if `u` is removed, a back edge that lands on `u` leads nowhere. The root has no ancestors, so it is an articulation point exactly when it has two or more DFS children.

[LeetCode 1568, Minimum Number of Days to Disconnect Island](https://leetcode.com/problems/minimum-number-of-days-to-disconnect-island/) uses this. In a grid of land and water, one day lets you turn one land cell into water. How many days until the grid is not exactly one island? The answer is 0, 1 or 2:

- **0** if there are already zero or several islands.
- **1** if there is a single land cell, or if the island has an articulation point.
- **2** otherwise.

Why never more than 2: the first land cell in reading order has at most two land neighbours, to its right and below. Delete them and it is cut off. Islands of one or two cells are the exceptions, and the rules above cover them: one cell takes 1 day, and two cells take 2.

```cpp title="solution.cpp" mark={22,25,47-49}
class Solution {
    int R, C, timer = 0;
    vector<vector<int>> g;
    vector<int> disc, low;
    bool hasCut = false;
    static constexpr int dr[4] = {1, -1, 0, 0}, dc[4] = {0, 0, 1, -1};

    void dfs(int u, int parent) {
        disc[u] = low[u] = ++timer;
        int children = 0;
        for (int d = 0; d < 4; ++d) {
            int r = u / C + dr[d], c = u % C + dc[d];
            if (r < 0 || r >= R || c < 0 || c >= C || !g[r][c]) continue;
            int v = r * C + c;
            if (v == parent) continue;
            if (disc[v]) {
                low[u] = min(low[u], disc[v]);
            } else {
                ++children;
                dfs(v, u);
                low[u] = min(low[u], low[v]);
                if (parent != -1 && low[v] >= disc[u]) hasCut = true;
            }
        }
        if (parent == -1 && children >= 2) hasCut = true;
    }

public:
    int minDays(vector<vector<int>>& grid) {
        g = grid;
        R = g.size();
        C = g[0].size();
        disc.assign(R * C, 0);
        low.assign(R * C, 0);

        int islands = 0, land = 0;
        for (int r = 0; r < R; ++r)
            for (int c = 0; c < C; ++c)
                if (g[r][c]) {
                    ++land;
                    if (!disc[r * C + c]) {
                        ++islands;
                        dfs(r * C + c, -1);
                    }
                }

        if (islands != 1) return 0;     // already disconnected (or no land at all)
        if (land == 1) return 1;        // removing the only cell leaves no island
        return hasCut ? 1 : 2;          // one cut cell, or else any two cells always do it
    }
};
```

The marked lines are the two articulation tests and the three-way answer.

## Strongly connected components

In a directed graph, two vertices are in the same strongly connected component (SCC) if each can reach the other. The same DFS works, with one addition: a stack of vertices that are discovered but not yet assigned to a component. When a vertex finishes with `low[u] == disc[u]`, nothing in its subtree can climb above it. So `u` is the root of a component, and everything above it on the stack belongs to that component. Pop down to `u`.

One detail matters. A back edge only counts if its target is still on the stack. An edge into a vertex that already belongs to a finished component must be ignored, and that is what the `onStack` check is for.

```cpp
void dfs(int u) {
    disc[u] = low[u] = ++timer;
    stack.push_back(u);
    onStack[u] = true;
    for (int v : adj[u]) {
        if (!disc[v]) {
            dfs(v);
            low[u] = min(low[u], low[v]);
        } else if (onStack[v]) {                 // edge into the current stack: same component
            low[u] = min(low[u], disc[v]);
        }
    }
    if (low[u] == disc[u]) {                     // u is the root of a component
        for (;;) {
            int v = stack.back();
            stack.pop_back();
            onStack[v] = false;
            comp[v] = comps;
            if (v == u) break;
        }
        ++comps;
    }
}
```

Here `disc`, `low` and `comp` are per-vertex vectors, `stack` and `onStack` track pending vertices, and `comps` counts the components found. Trace for the graph `0 → 1 → 2 → 0`, `2 → 3`, `3 ↔ 4`:

```text
vertex  disc  low  component
     0     1    1          1
     1     2    1          1
     2     3    1          1
     3     4    4          0
     4     5    4          0
```

Vertices 0, 1, 2 form one cycle and 3, 4 another, joined by the one-way link `2 → 3`. Component 0 is `{3, 4}` because it finishes first. Ids come out in reverse topological order: every edge between components goes from a higher id to a lower one, which I checked on 200,000 random graphs.

LeetCode has few problems that need SCCs directly, so 1192 and 1568 are the best practice for the low-link idea there. For SCCs themselves, CSES has two good ones: Flight Routes Check and Planets and Kingdoms.

## How I tested it

Each piece was checked against a brute-force version that shares no code with it, with AddressSanitizer and UBSan on. For bridges: 200,000 random connected graphs against "remove each edge and test connectivity", confirming 430,652 bridges. For 1568: 300,000 random grids up to 6 × 6 against trying every removal, with 141,225 zeros, 124,680 ones and 34,095 twos, so every branch ran. For SCCs: 200,000 random directed graphs against a reachability table. The iterative bridge finder handles the 100,000-vertex path in 14 ms at `-O2`, which is my timing, not LeetCode's.

## Easy to get wrong

- Mixing up `>` for bridges and `>=` for articulation points.
- Skipping the parent by vertex id. That is safe in 1192 because connections are never repeated. With parallel edges, skip by edge id, or a doubled edge will look like a bridge.
- Forgetting the `onStack` check in the SCC version.
- Starting the DFS from vertex 0 only. 1192 promises a connected graph, but in general start from every unvisited vertex.

## Takeaways

- `disc[v]` is when a vertex is first seen. `low[v]` is the earliest time its subtree can climb back to.
- A tree edge `u → v` is a bridge when `low[v] > disc[u]`. A vertex is an articulation point when some child has `low[v] >= disc[u]`, with a special rule for the root.
- For SCCs, push vertices on a stack and pop a whole component when `low[u] == disc[u]`.
- All of it is one DFS, so O(V + E).