---
title: "CUDA Fundamentals, Part 5: Shared Memory, Bank Conflicts and Warp Shuffles"
description: "Shared memory is the fast memory you manage yourself: why it has 32 banks, and how one padding column removes a 32-way conflict. Then warp shuffles, which skip memory entirely."
date: 2026-12-25
category: "Cuda"
tags: ["cuda", "gpu", "memory", "warp"]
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

## Warp shuffles

To pass a value from one thread to another, the usual route is shared memory: write, `__syncthreads()`, read.

Inside a warp there is a shortcut. A **shuffle** lets a lane read another lane's **register** directly:

- one instruction for the whole warp
- no shared memory, so no bank conflicts
- no barrier

The **lane ID** is a thread's position inside its warp: `threadIdx.x % 32` for a 1D block. For 2D blocks, flatten first: `(threadIdx.y * blockDim.x + threadIdx.x) % 32`.

### The four shuffles

Every shuffle has the same shape:

```c
T result = __shfl_X_sync(mask, var, n);
```

Each lane hands in its own `var`, and gets back `var` **from some other lane**. The four variants differ only in which lane that is:

| Shuffle | Lane L reads from | If there is no such lane |
|---|---|---|
| `__shfl_up_sync(mask, v, d)` | L − d (lower ID) | keeps its own value |
| `__shfl_down_sync(mask, v, d)` | L + d (higher ID) | keeps its own value |
| `__shfl_xor_sync(mask, v, m)` | L ^ m (bitwise XOR) | always exists (with full `width`) |
| `__shfl_sync(mask, v, src)` | lane `src` | always exists |

![Four panels on 8 lanes. up by 1: each lane gets its left neighbour's value, lane 0 keeps its own. down by 1: each lane gets its right neighbour's value, the last lane keeps its own. xor 1: neighbouring lanes swap. shfl from lane 2: every lane gets lane 2's value.](/uploads/cuda-shuffle-variants.svg)

What each one is good for:

- **up:** running totals (prefix sums), where each lane needs what came before it.
- **down:** reducing to lane 0.
- **xor:** reducing so that **every** lane gets the answer.
- **shfl:** broadcasting one lane's value to all lanes.

The **mask** says which lanes take part. `0xffffffff` means all 32. Every lane in the mask must actually reach the call.

#### How does XOR pick a partner?

`L ^ m` flips the bits of the lane ID where `m` has a 1. With `m` a power of two, it flips exactly one bit:

```
lane 5 = 00101
m = 2  = 00010
5 ^ 2  = 00111 = 7     and   7 ^ 2 = 5
```

So lanes always pair up and swap: 5 ↔ 7. Doing it twice gets you back where you started.

#### The full signatures

```c
T __shfl_sync     (unsigned mask, T var, int srcLane,        int width = warpSize);
T __shfl_up_sync  (unsigned mask, T var, unsigned int delta, int width = warpSize);
T __shfl_down_sync(unsigned mask, T var, unsigned int delta, int width = warpSize);
T __shfl_xor_sync (unsigned mask, T var, int laneMask,       int width = warpSize);
```

- **`T`** is `int`, `unsigned`, `long`, `long long` (and their unsigned versions), `float` or `double`. With `cuda_fp16.h` or `cuda_bf16.h` included, also `__half`, `__half2`, `__nv_bfloat16` and `__nv_bfloat162`.
- **4 or 8 bytes per lane** per call. A `float4` takes four shuffles, one per component.
- **Compute capability 5.0 and newer.** The old versions without `_sync` (`__shfl`, `__shfl_down`, …) were deprecated in CUDA 9 and don't exist at all for compute capability 7.0 and newer.

#### What does `width` do?

`width` splits the warp into independent groups of `width` lanes: 1, 2, 4, 8, 16 or 32. Each group behaves like a small warp whose lanes are numbered from 0.

With `width = 8`, lanes 0–7, 8–15, 16–23 and 24–31 are four separate groups:

| Shuffle | Out of range within the group |
|---|---|
| `__shfl_sync` | `srcLane` wraps around: it's taken modulo `width` |
| `__shfl_up_sync` | no wrap: the first `delta` lanes of each group keep their value |
| `__shfl_down_sync` | no wrap: the last `delta` lanes of each group keep their value |
| `__shfl_xor_sync` | reading an earlier group works; reading a later group returns your own value |

Use it when each group of 8 or 16 lanes works on a different item, for example one row each.

#### The rules

- **Mask:** each calling lane must have its own bit set, and every lane named in the mask (that hasn't exited) must call the **same** shuffle with the **same** mask. Otherwise the result is undefined.
- **Inactive source:** reading from a lane that isn't taking part returns an undefined value.
- **No memory barrier:** a shuffle moves registers only. It says nothing about the order of reads and writes to memory, so it doesn't replace `__syncwarp()` or `__syncthreads()` around shared memory.

### Summing a warp in 5 steps

Adding 32 values one after another takes 31 steps. With shuffles, the number of values combined doubles every step, so it takes log₂ 32 = **5**.

#### Method 1: XOR, the butterfly

```c
for (int i = 1; i < 32; i *= 2)            // 1, 2, 4, 8, 16
    value += __shfl_xor_sync(0xffffffff, value, i);
```

Each step, every lane adds its partner `lane ^ i`. The partner distance doubles each time, so the crossings get wider:

![XOR reduction on 8 lanes, steps i = 1, 2, 4. Each lane adds the value of lane XOR i; the crossings get wider each step. After 3 steps every lane holds the total.](/uploads/cuda-shuffle-xor-reduce.svg)

Partners add the same two numbers, so both end up equal. After the last step, **every lane holds the total**.

#### Method 2: down, the funnel

```c
for (int i = 16; i > 0; i /= 2)            // 16, 8, 4, 2, 1
    value += __shfl_down_sync(0xffffffff, value, i);
```

The top half hands its values to the bottom half, then the top half of that hands down again, and so on:

![Down-shuffle reduction on 8 lanes, steps i = 4, 2, 1. The tree feeding lane 0 is highlighted; lane 0 ends with the total. The other lanes' results are never used, and lanes with no source above them add their own value.](/uploads/cuda-shuffle-down-reduce.svg)

Only **lane 0** ends with the total. Lanes near the top have no lane `L + i` to read from, so they get their own value back and add it to itself. Their results are wrong, but nobody reads them.

#### Which one?

| | XOR | Down |
|---|---|---|
| Steps | 5 | 5 |
| Who has the total | every lane | lane 0 only |
| Use when | every lane needs it next | one lane writes it out |

For a max instead of a sum, replace `+=` with `value = fmaxf(value, ...)`.

> [!WARNING] Two ways to get garbage
> - A shuffle inside an `if` that only some lanes enter, with a mask that says all 32. The missing lanes never arrive.
> - With `down`, reading the result from any lane other than 0.

### Examples from the Programming Guide

The guide gives three short examples. Together with the down reduction above, they cover all four shuffles. `laneId = threadIdx.x & 0x1f` is the same as `threadIdx.x % 32`: 0x1f is 31, so `& 31` keeps the last 5 bits.

#### 1. Broadcast: `__shfl_sync`

```c
int value;
if (laneId == 0) value = arg;               // only lane 0 sets it
value = __shfl_sync(0xffffffff, value, 0);  // everyone reads lane 0
```

The other lanes' `value` is never set, and that's fine: nobody reads it. After the shuffle, all 32 lanes hold `arg`. Typical use: one lane computes or loads something, and the whole warp needs it.

#### 2. Running totals in groups of 8: `__shfl_up_sync` with `width = 8`

```c
int value = 31 - laneId;
for (int i = 1; i <= 4; i *= 2) {                 // 1, 2, 4
    int n = __shfl_up_sync(0xffffffff, value, i, 8);
    if ((laneId & 7) >= i) value += n;
}
```

Each lane ends with the sum of itself and every lane before it **in its group of 8** (an *inclusive scan*). For lanes 0–7, starting at 31 … 24:

| Lane | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| start | 31 | 30 | 29 | 28 | 27 | 26 | 25 | 24 |
| final | 31 | 61 | 90 | 118 | 145 | 171 | 196 | 220 |

Two details:

- **The shuffle runs in every lane, and only the add is conditional.** All 32 lanes are named in the mask, so all 32 must call it. Putting the shuffle inside the `if` would break the mask rule.
- **Why the `if` at all?** The first `i` lanes of each group have no lane `i` places below them, so they get their own value back. Adding it would double-count. `laneId & 7` is the position inside the group of 8.

#### 3. Warp sum: `__shfl_xor_sync`

```c
int value = 31 - laneId;
for (int i = 16; i >= 1; i /= 2)
    value += __shfl_xor_sync(0xffffffff, value, i, 32);
```

Every lane ends with 0 + 1 + … + 31 = **496**. This runs the offsets 16, 8, 4, 2, 1, the reverse of the butterfly above. For XOR the order doesn't matter: each step flips a different bit of the lane ID, and all five bits get flipped either way.

### Reducing a whole block: keep warps fully on or fully off

Shuffles only reach 32 lanes. To sum a whole block, say 256 values, the classic way goes through shared memory:

```c
__shared__ float s[256];
s[tid] = x;
__syncthreads();

for (int d = 128; d > 0; d /= 2) {      // 128, 64, 32, … 1
    if (tid < d) s[tid] += s[tid + d];
    __syncthreads();
}
// s[0] holds the total
```

![Tree reduction on 16 values: in each step the second half is added pairwise to the first half by the leading threads, until one value is left.](/uploads/cuda-block-reduction-giles.webp)

*Figure: Mike Giles, [CUDA Lecture 4](https://people.maths.ox.ac.uk/gilesm/cuda/lecs/lec4.pdf), p. 14.*

Each phase halves what's left: 128 additions, then 64, 32 … 1. So **not every thread can be busy**. In the last phase, 1 thread works and 255 wait. That's unavoidable. What you control is **how the idle threads are spread across warps**.

#### Why it matters

A warp issues one instruction for all 32 lanes ([Part 2](/posts/cuda-fundamentals-part-2/)). Lanes that fail the `if` are switched off, but they still sit in that instruction:

- a warp with **1** active lane costs the same as one with 32
- a warp with **0** active lanes skips the instruction and costs (almost) nothing

So you want idle threads **packed into whole idle warps**, not sprinkled across all of them.

#### Spread out vs packed

**Spread out:** `if (tid % (2*d) == 0) s[tid] += s[tid + d];` with d = 1, 2, 4 …

| Phase | Working threads | Warps that run |
|---|---|---|
| 1 | 0, 2, 4 … (128) | all 8, each half idle |
| 2 | 0, 4, 8 … (64) | all 8, each ¾ idle |
| 3 | 0, 8, 16 … (32) | all 8, each ⅞ idle |

**Packed:** `if (tid < d)`, as in the code above.

| Phase | d | Working threads | Warps that run |
|---|---|---|---|
| 1 | 128 | 0–127 | warps 0–3, full. Warps 4–7 skip. |
| 2 | 64 | 0–63 | warps 0–1, full |
| 3 | 32 | 0–31 | warp 0, full |

Same additions, far fewer warp-instructions. The packed version also avoids bank conflicts: `s[tid + d]` is stride 1 across a warp, while the spread-out version strides by `2d` words.

#### The last 32: switch to shuffles

Once `d` drops below 32, only part of warp 0 is working, and every remaining phase still pays for a `__syncthreads()`. That's exactly the job shuffles do well. Reduce in shared memory until 32 values are left, then let warp 0 finish with the 5-step shuffle tree: no barriers, no shared memory.

### Why can the GPU's sum differ from the CPU's?

In maths, `(a + b) + c = a + (b + c)`. In floating point, **every addition rounds** to the nearest number a float can hold, so the grouping changes which roundings happen.

A float keeps about 7 significant digits. Near 100,000,000 the gap between neighbouring floats is **8**, so adding 1 gets rounded away:

```c
float big = 1e8f, one = 1.0f;

(big + one) - big   // 0: 1e8 + 1 rounds back to 1e8
(big - big) + one   // 1: exact
```

Same three numbers, different grouping, different answers.

Another one: add `1.0f` to a running total in a loop. At 16,777,216 (2²⁴), `total + 1` rounds back to `total`. A float can't hold 16,777,217, so the sum **stops growing**.

A reduction changes the grouping:

```
CPU loop:      ((((a0 + a1) + a2) + a3) + ...)
shuffle tree:  ((a0 + a1) + (a2 + a3)) + ...
```

So the last digits can differ, and neither result is a bug. What follows from that:

- **Test with a tolerance, not `==`**, for example `fabs(gpu - cpu) <= 1e-5f * fabs(cpu)`.
- **The tree is usually more accurate.** A loop keeps adding small values to a growing total, which is the 2²⁴ problem. A tree adds numbers of similar size, so rounding error grows with log₂ N rather than N.
- **A fixed order gives the same answer every run.** A shuffle tree always adds in the same order. `atomicAdd` from many blocks adds in whatever order they finish, so the last bits can change between runs.

**References**

- NVIDIA, [CUDA C++ Best Practices Guide](https://docs.nvidia.com/cuda/pdf/CUDA_C_Best_Practices_Guide.pdf): Shared Memory
- NVIDIA, [CUDA C++ Programming Guide](https://docs.nvidia.com/cuda/pdf/CUDA_C_Programming_Guide.pdf): Shared Memory
- Mike Giles, [Oxford CUDA course](https://people.maths.ox.ac.uk/gilesm/cuda/), lectures 2 and 3; [lecture 4](https://people.maths.ox.ac.uk/gilesm/cuda/lecs/lec4.pdf) for warp shuffles
- NVIDIA, [CUDA C++ Programming Guide](https://docs.nvidia.com/cuda/pdf/CUDA_C_Programming_Guide.pdf): Warp Shuffle Functions
