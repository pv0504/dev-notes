---
title: "2088. Count Fertile Pyramids in a Land"
description: "A disguise dp problem"
date: 2026-12-15
category: "Competitive Programming"
tags: ["leetcode", "dp", "grid"]
---

[Problem](https://leetcode.com/problems/count-fertile-pyramids-in-a-land/description/?envType=daily-question&envId=2026-12-15)

So here the question asked was number of pyramids (both original and inverse structure), so initally i thought to apply dfs, but here distinct pyramids may have identical blocks, so dfs doesn't work

## Why and How DP?

### The general DP lesson
Whenever you encounter a problem involving shapes growing layer by layer, ask yourself:
1. Can I define the maximum size/height of a valid structure starting at each position?
2. Can I construct a larger structure using smaller structures?
3. Are smaller structures overlapping or being recomputed?

answers for all them are yes.

```cpp mark={21}
public:
    int countPyramids(vector<vector<int>>& grid) {
        int n = grid.size();
        int m = grid[0].size();

        vector<vector<int>> dp(n, vector<int>(m, 0));

        int ans = 0;

        // Count normal pyramids
        for (int i = n - 1; i >= 0; i--) {
            for (int j = 0; j < m; j++) {
                if (grid[i][j] == 0) continue;

                int left  = (j > 0 && i + 1 < n) ? dp[i + 1][j - 1] : 0;
                int mid   = (i + 1 < n) ? dp[i + 1][j] : 0;
                int right = (j + 1 < m && i + 1 < n) ? dp[i + 1][j + 1] : 0;

                dp[i][j] = 1 + min({left, mid, right});

                ans += dp[i][j] - 1;
            }
        }

        // Count inverse pyramids
        dp.assign(n, vector<int>(m, 0));

        for (int i = 0; i < n; i++) {
            for (int j = 0; j < m; j++) {
                if (grid[i][j] == 0) continue;

                int left  = (j > 0 && i > 0) ? dp[i - 1][j - 1] : 0;
                int mid   = (i > 0) ? dp[i - 1][j] : 0;
                int right = (j + 1 < m && i > 0) ? dp[i - 1][j + 1] : 0;

                dp[i][j] = 1 + min({left, mid, right});

                ans += dp[i][j] - 1;
            }
        }

        return ans;
    }
```
