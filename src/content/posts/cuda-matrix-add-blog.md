---
title: "CUDA Matrix Addition: 1D vs 2D Thread Indexing"
description: "Same matrix, two ways to number the threads. Does the shape of the grid matter?"
date: 2026-12-19
category: "Cuda"
tags: ["cuda", "gpu", "indexing"]
draft: true
---

Adding two matrices on a GPU is easy: one thread per element. The interesting questions are how to **number** the threads, and how to **store** the matrix.

## How is a matrix stored in GPU memory?

Flat, one row after another (**row-major**):

```text
matrix (2 × 3)        flat memory
[ a b c ]      →      a b c | d e f
[ d e f ]             row 0 | row 1
```

So element `(row, col)` lives at index `row * cols + col`. Every version below uses this layout. Only the thread numbering changes.

## How does a 1D grid cover it?

Treat the matrix as one long array. Each thread gets one index:

```c
__global__ void add_1d(const int* a, const int* b, int* c, int n) {
    int i = blockIdx.x * blockDim.x + threadIdx.x;
    if (i < n) c[i] = a[i] + b[i];
}

int n = rows * cols;
add_1d<<<(n + 255) / 256, 256>>>(a, b, c, n);
```

Consecutive threads cover consecutive elements. For a 256 × 256 matrix with 256 threads per block, each block happens to cover exactly one row.

![CUDA 1-D vector addition: blocks and threads cover consecutive indices.](/uploads/cuda-1d-vector-indexing.webp)

## How does a 2D grid cover it?

Make the grid look like the matrix: **x for columns, y for rows**.

```c
__global__ void add_2d(const int* a, const int* b, int* c, int rows, int cols) {
    int col = blockIdx.x * blockDim.x + threadIdx.x;   // x → column
    int row = blockIdx.y * blockDim.y + threadIdx.y;   // y → row
    if (row < rows && col < cols) {
        int i = row * cols + col;                      // same flat layout
        c[i] = a[i] + b[i];
    }
}

dim3 block(16, 16);
dim3 grid((cols + 15) / 16, (rows + 15) / 16);
add_2d<<<grid, block>>>(a, b, c, rows, cols);
```

Each block covers one tile of the matrix:

![CUDA 2-D indexing: blocks cover matrix tiles, with x mapped to columns and y to rows.](/uploads/cuda-2d-matrix-indexing.webp)

Worked example for block `(1, 1)`, thread `(2, 0)`:

```text
col = blockIdx.x * blockDim.x + threadIdx.x = 1 * 4 + 2 = 6
row = blockIdx.y * blockDim.y + threadIdx.y = 1 * 2 + 0 = 2   → element [2][6]
```

> [!TIP] Why x is the column
> `threadIdx.x` changes fastest inside a warp, and so does `col` in row-major memory. Neighbouring threads touch neighbouring addresses. That matters a lot for memory speed (coalescing), covered in a later post.

## Do I need a 2D array on the GPU?

No. A 2D **launch** doesn't need a 2D **allocation**: one flat buffer plus `row * cols + col` is the common approach.

The alternative, an `int**` with each row allocated separately, works but is slow to set up. It needs one `cudaMalloc` and one `cudaMemcpy` **per row**, plus a device array of row pointers. A CPU `vector<vector<int>>` has the same problem: its rows aren't contiguous, so it can't be copied in one call.

## Which SM ran my block?

The PTX register `%smid` reports the ID of the SM (Streaming Multiprocessor) running the current thread. One thread per block can record it:

```c
if (threadIdx.x == 0 && threadIdx.y == 0) {
    unsigned int smid;
    asm volatile("mov.u32 %0, %%smid;" : "=r"(smid));
    block_smid[blockIdx.y * gridDim.x + blockIdx.x] = smid;
}
```

The scheduler picks the SM, not you, and the mapping can change from run to run.

## What did the 256 × 256 run show?

<!-- TODO: before publishing, re-check the timing method (see notes at the end of this file). -->

| Version | Kernel time | End-to-end |
|---|---:|---:|
| 1D, 256 threads per block | 2.22 µs | ~26 ms |
| 2D, 16 × 16 threads per block | 2.23 µs | ~27 ms |
| 2D, `int**` rows | 2.40 µs | ~4.6 s |

- **1D vs 2D:** the same, within the timer's resolution (about 1 µs per tick). The grid shape didn't matter here.
- **`int**`:** the kernel is barely slower, but setup is far slower, because of the per-row allocations and copies.

## Takeaway

1. Store the matrix **flat**. Pick 1D or 2D indexing for **readability**: the GPU doesn't care much.
2. Map **x → columns**, so neighbouring threads touch neighbouring memory.
3. Avoid per-row allocations. The cost isn't in the kernel, it's in moving the data.

<!--
NOTES FOR REVANTH (not rendered):
1. ~4.6 s for the int** version is suspicious. 3 matrices × 256 rows is ~770 small cudaMalloc + cudaMemcpy
   calls, which should take tens of milliseconds, not seconds. Check what the timer covers
   (per-element copies? cudaMalloc inside a loop? a sync per row?) before publishing that number.
2. The ~26 ms end-to-end for 1D/2D probably includes CUDA's one-time setup on the first call
   (same first-launch effect as the divergence lab). Do a warm-up call before starting the timer.
3. Kernel times of ~2 µs are near the timer's ~1 µs tick. Time 100+ launches and divide.
-->
