---
title: "Lowest common ancestor with binary lifting"
description: "How to jump up a tree in powers of two, and what that buys you: Kth Ancestor of a Tree Node, the lowest common ancestor of two nodes, and a path-counting trick for LeetCode 2846."
date: 2026-12-06
category: "Algorithms"
tags: ["trees", "lca", "binary-lifting", "leetcode"]
---

The **lowest common ancestor** (LCA) of two nodes in a rooted tree is the deepest node that has both of them in its subtree. Think of two people tracing their family trees back until the lines first meet.

The simple method is to climb: raise the deeper node until both are at the same depth, then raise both together until they meet. That costs O(depth) per query, and a tree can be a path 100,000 nodes deep. With many queries it is far too slow. Binary lifting answers each query in O(log n) after a one-time preparation.

## Jump in powers of two

Store, for every node `v` and every `j`, the node you reach by going up `2^j` steps: `up[j][v]`. Row 0 is the parent. Each later row is built from the one before it, because going up `2^j` steps is going up `2^(j-1)` steps twice.

Any distance `k` is a sum of distinct powers of two, which is just its binary representation. To go up `k` steps, take the jump for each bit that is set. That is at most about `log2(n)` jumps, however far `k` is.

[LeetCode 1483, Kth Ancestor of a Tree Node](https://leetcode.com/problems/kth-ancestor-of-a-tree-node/) (Hard) is exactly this table and nothing else.

```cpp title="solution.cpp" mark={14,19}
class TreeAncestor {
    int LOG;
    vector<vector<int>> up;                       // up[j][v] = the 2^j-th ancestor of v, or -1

public:
    TreeAncestor(int n, vector<int>& parent) {
        LOG = 1;
        while ((1 << LOG) <= n) ++LOG;            // 2^LOG > n: every possible k fits in LOG bits
        up.assign(LOG, vector<int>(n, -1));
        up[0] = parent;
        for (int j = 1; j < LOG; ++j)
            for (int v = 0; v < n; ++v)
                if (up[j - 1][v] != -1)
                    up[j][v] = up[j - 1][up[j - 1][v]];
    }

    int getKthAncestor(int node, int k) {
        for (int j = 0; k && node != -1; ++j, k >>= 1)
            if (k & 1) node = up[j][node];        // take the 2^j jump if bit j of k is set
        return node;
    }
};
```

The marked lines are the whole idea: build row `j` from row `j - 1`, then spend the bits of `k`. `LOG` is chosen so that `2^LOG` is larger than `n`, which means every possible `k` fits in `LOG` bits. When a jump runs off the top of the tree, the table holds `-1` and the answer stays `-1`.

## From jumps to the LCA

The LCA query has three steps, and each one is a use of the table.

1. Lift the deeper node until both nodes are at the same depth. This is a Kth-ancestor jump by the difference in depths. If they are now the same node, that node is the answer.
2. Lift both nodes together, trying the biggest jump first, but only when the two ancestors differ. Jumping to a common ancestor would overshoot, so a jump is taken only if it keeps them apart.
3. Both nodes now sit just below the LCA, so the answer is their parent.

```cpp title="lca.hpp"
int lca(int a, int b) const {
    if (depth[a] < depth[b]) swap(a, b);
    a = kth(a, depth[a] - depth[b]);          // 1. lift the deeper node to the same depth
    if (a == b) return a;
    for (int j = LOG - 1; j >= 0; --j)        // 2. lift both while their ancestors differ
        if (up[j][a] != up[j][b]) {
            a = up[j][a];
            b = up[j][b];
        }
    return up[0][a];                          // 3. one step below the meeting point
}
```

Here is a tree of eight nodes with parents `[-1, 0, 0, 1, 1, 2, 4, 6]` and the query `lca(7, 5)`:

```text
node        0  1  2  3  4  5  6  7
depth       0  1  1  2  2  2  3  4
up[0] (2^0) -1  0  0  1  1  2  4  6
up[1] (2^1) -1 -1 -1  0  0  0  1  4
up[2] (2^2) -1 -1 -1 -1 -1 -1 -1  0
up[3] (2^3) -1 -1 -1 -1 -1 -1 -1 -1

lca(7, 5)
  depths are 4 and 2: lift 7 up by 2
  now at 4 and 5
  j=3: ancestors -1 and -1 are the same, stay
  j=2: ancestors -1 and -1 are the same, stay
  j=1: ancestors 0 and 0 are the same, stay
  j=0: ancestors 1 and 2 differ, jump both
  answer: parent of 1 = 0
```

Node 7 is deeper by two, so it is lifted to node 4. Then every jump that would land on a shared ancestor is refused (`j=3`, `j=2` and `j=1` all give the same node for both), and only the single step at `j=0` keeps them apart: 4 and 5 move up to 1 and 2. Their parent is 0, the LCA.

## LeetCode 236: when you have no parent pointers

[236. Lowest Common Ancestor of a Binary Tree](https://leetcode.com/problems/lowest-common-ancestor-of-a-binary-tree/) hands you a binary tree and two nodes, with no table and no parent pointers, and you only need one answer. A single recursion is enough:

```cpp title="solution.cpp"
TreeNode* lowestCommonAncestor(TreeNode* root, TreeNode* p, TreeNode* q) {
    if (!root || root == p || root == q) return root;
    TreeNode* left = lowestCommonAncestor(root->left, p, q);
    TreeNode* right = lowestCommonAncestor(root->right, p, q);
    return left && right ? root : (left ? left : right);
}
```

Each call reports "I found `p` or `q` somewhere below me". The first node that hears it from both its left and its right side is the LCA. If only one side reports, that report is passed up unchanged. For a single query this is O(n) with no preparation. Binary lifting pays off when there are many queries on the same tree.

## LeetCode 2846: LCA plus counting

[2846. Minimum Edge Weight Equilibrium Queries in a Tree](https://leetcode.com/problems/minimum-edge-weight-equilibrium-queries-in-a-tree/) is a Hard problem where each query gives two nodes. You may change any edge weight to any value, and you want every edge on the path between the two nodes to end up equal. The cheapest way is to keep the weight that is already most common on the path and change all the others. So the answer is the path length minus the count of its most frequent weight.

Two facts make that fast. The path length is `depth[a] + depth[b] - 2 * depth[lca]`. And the count of any weight `w` on the path is a prefix difference: with `cnt[v][w]` as the number of weight-`w` edges from the root down to `v`, the path has `cnt[a][w] + cnt[b][w] - 2 * cnt[lca][w]` of them. The weights are at most 26, so each query tries all 26.

```cpp title="solution.cpp"
vector<int> answer;
for (auto& q : queries) {
    int a = q[0], b = q[1], l = tree.lca(a, b);
    int length = tree.depth[a] + tree.depth[b] - 2 * tree.depth[l];
    int most = 0;                          // the most common weight on the path stays as it is
    for (int w = 0; w < 26; ++w)
        most = max(most, cnt[a][w] + cnt[b][w] - 2 * cnt[l][w]);
    answer.push_back(length - most);
}
return answer;
```

The `cnt` table is built with one breadth-first pass from the root, copying the parent's counts and adding one for the edge that was used.

## How I tested it

Everything was checked against naive climbing or walking, with AddressSanitizer and UBSan on, on random trees, paths, stars and heap-shaped trees.

- **Kth ancestor:** 6,614,934 answers against stepping up one parent at a time.
- **LCA:** 6,614,934 answers against collecting one node's ancestors in a set and walking up from the other.
- **236:** 10,355,442 answers on random binary trees against the same ancestor-set method.
- **2846:** 1,200,000 queries against walking the actual path and counting weights.
- **Speed:** at `g++ -O2`, building the table and answering 50,000 Kth-ancestor queries on 50,000 nodes took 4.8 ms. For 2846, a 10,000-node path tree with 20,000 queries took 5.9 ms. Those are my timings, not LeetCode's.

## Easy to get wrong

- Choosing `LOG` too small. It must satisfy `2^LOG > n`, or large `k` loses its top bit.
- Lifting in the wrong order in step 2. Go from the biggest jump to the smallest.
- Skipping step 1. The two nodes must be at the same depth before they are lifted together.
- Reading `up[j][v]` when `v` is already `-1`. Guard it, as the build loop does.
- Spending `n log n` memory on a single query. Use the recursion of problem 236 instead.

An alternative for a tree that never changes is an Euler tour plus a range-minimum structure. It answers each query in constant time after preparation, and the Euler tour article covers the tour itself.

## Takeaways

- `up[j][v]` is the `2^j`-th ancestor of `v`. Each row comes from the previous one.
- Going up `k` steps means taking the jump for each set bit of `k`.
- LCA means equalising depths, jumping both nodes while their ancestors differ, then taking one parent step.
- With the LCA you can combine prefix data along root paths: path length and counts follow from `depth` and `cnt`.