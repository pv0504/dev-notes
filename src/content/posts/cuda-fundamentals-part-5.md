---
title: "CUDA Fundamentals, Part 5: Shared Memory and Bank Conflicts"
description: "Shared memory is the fast memory you manage yourself. Why it is split into 32 banks, and how one padding column removes a 32-way conflict."
date: 2026-12-25
category: "Cuda"
tags: ["cuda", "gpu", "memory"]
draft: true
---

*Notes from learning CUDA, Stage 1. Follows [Part 4](/posts/cuda-fundamentals-part-4/).*

## Shared memory

**Shared memory** is a small, fast scratchpad on each SM. Your code fills it, every thread in the block can read it, and it lives until the block finishes.

It is the same SRAM as L1: each A40 SM has 128 KB, split between the two. A block can use up to 48 KB normally, and up to 99 KB if it asks for it at launch. The difference is who decides what lives there:

| | Shared memory | L1 |
|---|---|---|
| Filled by | your code (`tile[t] = a[i]`) | hardware, on global loads |
| Visible to | every thread in the block | nobody directly: it's a cache |
| Can data disappear? | no, until the block ends | yes, evicted any time |
| Needs `__syncthreads()` | yes | no |

Shared memory is a scratchpad **you** manage. L1 is a cache that manages **itself**. Use shared memory when you *know* the data will be reused.

### The classic case: matrix multiplication

[Part 3](/posts/cuda-fundamentals-part-3/) walked through it. In short: in the simple version, each thread computing one element of C reads a whole row of A and a whole column of B from global memory. The 16 threads of a block that share a row of C all read the **same** row of A, each on its own.

Tiling fixes that. A 16 × 16 block computes one 16 × 16 tile of C and walks along A and B one tile at a time:

1. **Load:** each thread copies one element of the A tile and one of the B tile into shared memory.
2. **Wait** (`__syncthreads()`) until the whole tile is there.
3. **Multiply:** each thread does 16 multiply-adds, reading only shared memory.
4. **Wait** again, so nobody overwrites a tile another thread is still reading.

![Matrix multiplication with shared memory: a block computes a BLOCK_SIZE × BLOCK_SIZE tile Csub, using a row of tiles from A (blockRow) and a column of tiles from B (blockCol).](/uploads/cuda-matmul-with-shared.webp)
*Image: NVIDIA, CUDA C++ Programming Guide, Figure 9*

Each value now comes from global memory once per block instead of 16 times: **16× less traffic**.

## Bank conflicts

### Why is shared memory split into banks?

To serve a whole warp at once, shared memory would need 32 independent reads per cycle. One big memory with 32 read ports would be huge and slow. Instead it is **32 small memories (banks)** side by side, each serving one 4-byte word per cycle. When the 32 lanes hit 32 different banks, the warp is served in one cycle: 128 bytes per cycle per SM.

Consecutive 4-byte words go to consecutive banks:

$$\text{bank} = \left(\frac{\text{byte address}}{4}\right) \bmod 32$$

So `float s[]`: `s[0]` is in bank 0, `s[1]` in bank 1, …, `s[31]` in bank 31, and `s[32]` back in bank 0.

### What is a conflict?

Two lanes asking for **different words in the same bank**. The bank serves them one after another, and the warp waits for the slowest bank.

Think of 32 checkout tills: 32 customers at 32 tills take one round; all 32 at one till take 32 rounds.

![Stride 1: 1 round. Stride 2: 2 rounds. Stride 32: 32 rounds. Stride 33: 1 round.](/uploads/cuda-shared-memory-banks.svg)

For lane *i* reading `s[i * d]` (a stride of *d* words):

| Stride *d* | Banks hit | Rounds = gcd(*d*, 32) |
|---:|---:|---:|
| 1 | 32 | 1 |
| 2 | 16 | 2 |
| 4 | 8 | 4 |
| 32 | 1 | 32 |
| any odd | 32 | 1 |

### Why does one padding column fix a transpose?

Reading a **column** of `float tile[32][32]`: lane *i* reads `tile[i][c]`, at word `32i + c`. Every lane lands in bank *c*: 32 rounds.

Add one unused column:

```c
__shared__ float tile[32][33];
```

Now `tile[i][c]` is at word `33i + c`, in bank `(i + c) mod 32`: a different bank for every lane, 1 round. The cost is 32 wasted floats per tile.

### Why 33, and not just "not a multiple of 32"?

Because 33 ≡ 1 (mod 32). What matters is that the row length shares no factor with 32, so it must be **odd**. A row length that merely isn't a multiple of 32 can still conflict:

| Row length | gcd with 32 | Banks used | Rounds |
|---:|---:|---:|---:|
| 32 | 32 | 1 | 32 |
| 33 | 1 | 32 | **1** |
| 34 | 2 | 16 | 2 |
| 48 | 16 | 2 | 16 |

Rounds = gcd(row length, 32); banks used = 32 ÷ that. `[32][31]` would also be conflict-free, but 31 columns can't hold a 32-wide tile: padding adds columns, it never removes them.

### Is it a conflict if all 32 lanes read the same word?

No. The bank reads the word once and **broadcasts** it: one round. A conflict needs *different* words in the *same* bank.

### When is copying to shared memory a waste?

Shared memory pays off in two cases:

- **Reuse:** a value loaded once is read by several threads (matmul tiles).
- **Rearranging:** it turns an uncoalesced global pattern into a coalesced one (transpose, below).

If neither applies, as in vector add or a plain copy, it's pure overhead: an extra store, a `__syncthreads()` and an extra load for nothing. Small, incidental reuse is often caught by L1 for free anyway.

## Measured on my A40

### Bank stride sweep

One warp, one block. Each lane reads `s[(lane * stride) % 2048]` from shared memory 1,024 times, timed inside the kernel with `clock64()` (event timing is far too coarse for this):

```c
volatile float* vs = s;          // force a real load every iteration
long long start = clock64();
for (int it = 0; it < 1024; ++it) sum += vs[idx];
long long stop = clock64();
out[lane] = sum;                 // keep the result, or the loop is deleted
```

| Stride | Cycles per read | Rounds = gcd(stride, 32) |
|---:|---:|---:|
| 1 | 5.6 | 1 |
| 2 | 5.6 | 2 |
| 4 | 8.6 | 4 |
| 8 | 16.6 | 8 |
| 16 | 32.6 | 16 |
| 32 | 64.6 | 32 |
| 33 | 5.6 | 1 |

- **From stride 4 up, each extra round costs about 2 cycles.** Doubling the stride doubles the time, exactly as gcd(stride, 32) predicts.
- **Stride 33 costs the same as stride 1.** An odd stride is conflict-free: the padding trick, measured.
- **Stride 2 looks free, but isn't.** Its 2 rounds take about 4 cycles, less than the loop's own floor of 5.6 cycles (load, add, loop overhead). The conflict is there, hidden under other work. So: cycles ≈ max(5.6, 2 × rounds).

The "2 cycles per round" is what this one-warp test shows, not an official figure.

### Transpose: does padding help?

Four kernels, 32 × 8 threads per block, each thread handling 4 rows of a 32 × 32 tile:

- **copy:** same tile pattern, no transpose. The ceiling.
- **naive:** `out[x][y] = in[y][x]`. Coalesced reads, strided writes.
- **shared `[32][32]`:** read a tile coalesced, write it out coalesced, transposing inside shared memory. Reading a tile column is a 32-way conflict.
- **shared `[32][33]`:** the same with one padding column.

```c
template <int PAD>
__global__ void transposeShared(float* out, const float* in, int n) {
    __shared__ float tile[32][32 + PAD];
    int x = blockIdx.x * 32 + threadIdx.x;
    int y = blockIdx.y * 32 + threadIdx.y;
    for (int j = 0; j < 32; j += 8)
        tile[threadIdx.y + j][threadIdx.x] = in[(y + j) * n + x];   // row: no conflict
    __syncthreads();
    x = blockIdx.y * 32 + threadIdx.x;
    y = blockIdx.x * 32 + threadIdx.y;
    for (int j = 0; j < 32; j += 8)
        out[(y + j) * n + x] = tile[threadIdx.x][threadIdx.y + j];  // column: conflicts unless PAD
}
```

I ran it at two sizes:

| Kernel | 4096 × 4096 (64 MB) | 512 × 512 (1 MB) |
|---|---:|---:|
| copy | 553 GB/s | 797 GB/s |
| naive | 247 | 195 |
| shared `[32][32]` | 531 | 441 |
| shared `[32][33]` | 535 | **794** |

**Naive → shared is the big win at both sizes.** Naive writes down columns, so each warp's store touches 32 different sectors. Through shared memory, both the global read and the global write are coalesced.

**At 4096, padding does nothing (531 → 535).** The matrices are far bigger than L2, so every warp spends most of its time waiting for DRAM. A few dozen cycles of bank conflict overlap with that wait while other warps run. The conflict costs time, but it isn't the bottleneck.

**At 512, padding is worth 1.8× (441 → 794).** 1 MB matrices fit in the 6 MB L2, so global memory gets cheap (copy hits 797 GB/s, above the 567 GB/s DRAM ceiling). Now the bank conflict is on the critical path, and removing it brings the shared kernel level with copy.

> [!IMPORTANT]
> The same kernel, the same conflict. What changed is what limits the kernel. Fix the bottleneck you actually have: measure first.

> [!WARNING] Timing tiny kernels
> At 512 × 512 each kernel runs for 3–11 µs, close to the launch overhead. My first run timed one launch per event pair and got rounded, noisy numbers. Timing 100 back-to-back launches per event pair and dividing by 100 fixed it.

**References**

- NVIDIA, [CUDA C++ Best Practices Guide](https://docs.nvidia.com/cuda/pdf/CUDA_C_Best_Practices_Guide.pdf): Shared Memory
- NVIDIA, [CUDA C++ Programming Guide](https://docs.nvidia.com/cuda/pdf/CUDA_C_Programming_Guide.pdf): Shared Memory
- Mike Giles, [Oxford CUDA course](https://people.maths.ox.ac.uk/gilesm/cuda/), lectures 2 and 3
