---
title: "Eulerian paths: using every edge exactly once"
description: "Turn each pair into a one-way road and LeetCode 2097 becomes a classic graph question. When does a route over every road exist, and how does Hierholzer's short algorithm find it in linear time?"
date: 2026-12-06
category: "Algorithms"
tags: ["graphs", "eulerian-path", "hierholzer", "leetcode"]
---

[LeetCode 2097, Valid Arrangement of Pairs](https://leetcode.com/problems/valid-arrangement-of-pairs/) is a Hard problem with a short statement. You get pairs `[start, end]` and must put them in a line so that every pair ends where the next one starts. Think of one-way dominoes that you can lay in a row but never flip. Any valid order is accepted, and one is guaranteed to exist.

```text
pairs  = [[5,1], [4,5], [11,9], [9,4]]
answer = [[11,9], [9,4], [4,5], [5,1]]       11 → 9 → 4 → 5 → 1
```


## Pairs are roads

Make every number a place and every pair a one-way road from `start` to `end`. An arrangement is then a trip that drives down every road exactly once, since neighbouring pairs share an endpoint. That is an **Eulerian path**.

```text
1 → 2
2 → 1               trip: 1 → 2 → 1 → 3
1 → 3
```

This is example 3 from the problem. The trip passes through place 1 twice, which is fine. Using a road twice is what is not allowed.

## When does the trip exist?

For each place, count `out − in`: roads leaving minus roads arriving. Whenever the trip passes through a place it arrives by one road and leaves by another, so passing through never changes that count. Only the first and last places can be off.

| Trip | Condition |
| --- | --- |
| Circuit (ends where it started) | `out − in = 0` for every place |
| Path (ends somewhere else) | One place has `+1` (the start), one has `−1` (the end), all others have `0` |

The roads also have to form one connected piece. The problem promises a valid arrangement, so we never check any of this. We only borrow one fact from it: **in the path case the trip must begin at the place where `out − in = +1`.** In a circuit any place works.

> [!NOTE]
> Euler used this kind of counting in 1736 on the seven bridges of Königsberg. With two-way bridges the test is parity: a walk over every bridge once needs zero or two places with an odd number of bridges. The four land masses had 5, 3, 3 and 3, so no such walk exists.

## Hierholzer's algorithm

Starting at the right place, the obvious plan is to keep driving down unused roads. That can strand you. In the example above, going `1 → 3` first leaves you stuck at 3 while `1 → 2` and `2 → 1` are still unused.

Hierholzer's idea, published in 1873, is to treat being stuck as information, not failure. When you are stuck, write the place down, step back one place, and carry on from there. Places get written down in the order they get stuck, which is the trip **in reverse**, so reverse the list at the end.

Here is that on the example. The stack is the walk so far, and the last column is what has been written down. Read it top to bottom:

```text
stack                        action         path (emitted so far)
[1]                          walk 1->3      []
[1 3]                        emit 3         [3]
[1]                          walk 1->2      [3]
[1 2]                        walk 2->1      [3]
[1 2 1]                      emit 1         [3 1]
[1 2]                        emit 2         [3 1 2]
[1]                          emit 1         [3 1 2 1]
[]                           reverse        
path = [1 2 1 3]
```

Place 3 gets stuck first, so it is written down first, and it is the last place of the trip. Then the walk returns to 1, drives the loop `1 → 2 → 1`, and gets stuck again. Reversed, the list is `1 2 1 3`.

Why is stepping back safe? Once the first walk has used up roads from the start to the end, every place is balanced. A walk through balanced places can only get stuck where it started. So any leftover roads form loops that begin and end at a place the trip already passed through, and each loop can be spliced in right there.

## The code

The whole algorithm is eight lines of recursion. A place is written down only when it has no unused road left.

```cpp
void dfs(int v) {
    while (!adj[v].empty()) {
        int u = adj[v].back();
        adj[v].pop_back();                // use the road v -> u
        dfs(u);
    }
    path.push_back(v);                    // stuck: write v down
}
```

Below is done with iterative dfs, because the recursion may go deep.


```cpp title="solution.cpp" mark={12-14,20-22}
class Solution {
public:
    vector<vector<int>> validArrangement(vector<vector<int>>& pairs) {
        unordered_map<int, vector<int>> adj;  // unused roads per place
        unordered_map<int, int> balance;  // out minus in, per place
        for (auto& p : pairs) {
            adj[p[0]].push_back(p[1]);
            ++balance[p[0]];
            --balance[p[1]];
        }

        int start = pairs[0][0];  // circuit: any place works
        for (auto& [v, b] : balance)
            if (b == 1) { start = v; break; }  // path: must start here

        vector<int> path;  // built backwards
        vector<int> stack = {start};
        while (!stack.empty()) {
            int v = stack.back();
            if (adj[v].empty()) {  // stuck: write v down
                path.push_back(v);
                stack.pop_back();
            } else {  // walk an unused road
                stack.push_back(adj[v].back());
                adj[v].pop_back();
            }
        }
        reverse(path.begin(), path.end());

        vector<vector<int>> ans;
        for (size_t i = 0; i + 1 < path.size(); ++i)
            ans.push_back({path[i], path[i + 1]});
        return ans;
    }
};
```

The marked lines are the two decisions: where to start, and when to write a place down. The pairs go into `adj` as roads, and `balance` is the `out − in` count from earlier.

## What breaks with the wrong start

The tempting start is `pairs[0][0]`, the first number in the input. For the first example that is 5, a place in the middle of the trip. Same code, two starts:

```text
start at the right vertex  start=11  path = 11 9 4 5 1   (4 of 4 edges used)
start at pairs[0][0]       start=5   path = 5 1   (1 of 4 edges used)
```

From 5 you drive one road and get stuck, with three roads never used. The start has to be the place with `out − in = +1`.

## Cost, and how I tested it

Every road is pushed onto the stack once and popped once, so the time and the space are both O(V + E) on average with hash maps.

I checked the solution against a separate checker (same set of pairs, and every end equal to the next start) on 300,000 random solvable inputs with AddressSanitizer and UBSan on. It also handled inputs of about 100,000 pairs, a long path, one big cycle and a dense graph, in 10 to 140 ms each on my machine. Those are my timings, not LeetCode's.

## Easy to get wrong

- Starting from `pairs[0][0]` when the graph is a path, as above.
- Forgetting the final reverse. The places come out last to first.
- Consuming roads from the front of a vector. Erasing at the front is O(n) each time, so take from the back.
- Indexing an array by the number. Values go up to a billion, so use a hash map.

## Why this one is easy

Visiting every place exactly once, a Hamiltonian path, sounds like a close cousin. It is NP-complete, and no fast algorithm is known. Visiting every road exactly once takes linear time. The difference is that the Eulerian question is settled by local counting at each place plus connectivity, so there is nothing to search through.

The same idea shows up elsewhere. Short DNA reads can be turned into roads of a de Bruijn graph, which is the idea behind several genome assemblers. Two LeetCode problems with the same shape are [332. Reconstruct Itinerary](https://leetcode.com/problems/reconstruct-itinerary/) and [753. Cracking the Safe](https://leetcode.com/problems/cracking-the-safe/).

## Takeaways

- Turn pairs into one-way roads. A valid arrangement is a trip over every road once.
- Count `out − in` per place. The start is the place with `+1`, or any place if all are `0`.
- Walk until stuck, write the stuck place down, step back, repeat. Reverse the list at the end.
- Use an explicit stack for 100,000 edges, and take roads from the back of each list.