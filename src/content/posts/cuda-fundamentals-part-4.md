---
title: "CUDA Fundamentals, Part 4: Coalescing"
description: "How a warp's 32 reads become memory transactions, and why ECC on GDDR makes wasted ones cost more."
date: 2026-12-22
category: "Cuda"
tags: ["cuda", "gpu", "memory"]
draft: true
---

*Notes from learning CUDA, Stage 1. Follows [Part 3](/posts/cuda-fundamentals-part-3/).*

## What is coalescing?

Global memory never sends a single float. It moves **32-byte sectors**.

**Coalescing** means a warp's 32 threads read nearby addresses, so they share a few sectors instead of needing 32.

- `a[i]`: 128 bytes side by side → **4 sectors**, 100% useful.
- `a[8 * i]`: every thread in its own sector → **32 sectors**, 12.5% useful.

![a[i] aligned: 4 sectors, 100% useful. a[i + 1]: 5 sectors, 80% useful. a[8 * i]: 32 sectors, 12.5% useful.](/uploads/cuda-coalescing-sectors.svg)

For stride *s*, useful fraction = 1 / min(*s*, 8). Past 8 it can't get worse: 32 threads, at most 32 sectors.

## How many transactions?

On compute capability 6.0 and newer:

> [!IMPORTANT]
> Transactions = the number of distinct 32-byte sectors the warp touches.

`a[i]` → 4. `a[2 * i]` → 8. `a[i + 1]` → 5.

Only touched sectors are fetched, but each one whole. Order inside the warp doesn't matter.

### What does an offset cost?

```c
__global__ void offsetCopy(float* out, const float* in, int offset) {
    int i = blockIdx.x * blockDim.x + threadIdx.x + offset;
    out[i] = in[i];
}
```

- **Offset 0:** the warp's 128 bytes fill exactly 4 sectors.
- **Offset 1:** the same 128 bytes now straddle a sector boundary → **5 sectors**. One extra fetch for nothing.
- **Offset 8, 16, 24…:** 8 floats = 32 bytes, so the warp is sector-aligned again → back to 4.

NVIDIA's Best Practices Guide measures this on a V100 (Figure 5, "Performance of offsetCopy kernel"). Bandwidth peaks at about 780 GB/s at offsets 0, 8, 16, 24 and 32, and sits around 710 GB/s everywhere else.

5 sectors instead of 4 predicts a 20% loss. The measured loss is closer to 10%. Why?

```
sector:   S0  | S1 | S2 | S3 | S4  | S5 | S6 | S7 | S8
warp 0 (floats 1-32):  S0 S1 S2 S3 S4
warp 1 (floats 33-64):             S4 S5 S6 S7 S8
```

Neighbouring warps share the boundary sector. The first warp to ask brings S4 from DRAM into L2; the second finds it there. So DRAM still sends almost every sector once, and the over-fetch is paid mostly in cache traffic.

Some loss remains:

- Each warp still makes 5 requests, not 4.
- A hit needs the neighbour to ask before S4 is evicted.
- Neighbouring blocks often run on different SMs, which share only L2.

This works because every neighbour reuses the extra sector. With strided or random access, nobody comes back for the over-fetched bytes, and you pay in full.

### What does a stride cost?

Strides show up all the time with matrices: reading down a column of a row-major matrix is a stride of one row.

```c
__global__ void strideCopy(float* out, const float* in, int stride) {
    int i = (blockIdx.x * blockDim.x + threadIdx.x) * stride;
    out[i] = in[i];
}
```

At stride 2, a warp's 32 floats are spread over 64, so **8 sectors**, half of each wasted:

![Stride 2: threads 0 to 31 read every other float. The warp touches 8 sectors; in each, 4 floats are used and 4 are wasted. 256 bytes moved for 128 useful, 50%.](/uploads/cuda-stride-2-sectors.svg)

Unlike the offset case, no neighbouring warp wants the wasted floats: warp 1 starts at float 64, after warp 0's sectors end. The cache has nothing to reuse.

As the stride grows, each warp touches more sectors, until stride 8, where every thread has its own: **32 sectors** per warp. Here both the read *and* the write are strided, so both pay.

NVIDIA's V100 measurement (Best Practices Guide, Figure 7) against what sector counting predicts:

![Copy with stride on a V100. Prediction (780 GB/s ÷ min(stride, 8)) falls to 390 at stride 2 and is flat at about 98 from stride 8. NVIDIA's measurement falls faster: about 275 at stride 2, about 70 at stride 8, about 45 by stride 16.](/uploads/cuda-stride-predicted-vs-measured.svg)

The shape matches: a cliff from stride 1 to 2, then a slow fall. But the measured curve sits **below** the prediction and keeps falling past 8, where the sector count stops changing. So sector counting explains most of the loss, not all of it. My A40 shows the same thing: see [the stride sweep](#stride-sweep) below.

Some older 5.2 GPUs could cache global loads in L1. Then the unit was a **128-byte segment**: same counting, bigger pieces, more waste. For `a[32 * i]` that's 4 KB moved instead of 1 KB. On modern GPUs, count 32-byte sectors.

## Built-in vector types

CUDA has small structs that pack 1–4 values of one basic type:

```c
float4 v = make_float4(1, 2, 3, 4);   // v.x, v.y, v.z, v.w
int2   p = make_int2(x, y);
```

The name says it: `float4` is 4 floats (16 bytes), `int2` is 2 ints (8 bytes), `uchar4` is 4 bytes.

The Programming Guide's alignment table (Built-in Vector Types) boils down to:

| Type | Size | Alignment | Loads as |
|---|---:|---:|---|
| `float` | 4 | 4 | one 4-byte load |
| `float2` | 8 | 8 | one 8-byte load |
| `float4` | 16 | 16 | one 16-byte load |
| `float3` | 12 | **4** | three 4-byte loads |

For 1, 2 and 4 components, **alignment = size**. The 3-component types only get the alignment of their base type.

### Why must an 8-byte load start at a multiple of 8, and a 16-byte one at a multiple of 16?

Because then it can never straddle a boundary. 32 is a multiple of 4, 8 and 16, so an aligned 4, 8 or 16-byte value always sits inside one 32-byte sector.

A 16-byte value starting at byte 24 would cover bytes 24–39: the end of one sector and the start of the next. The hardware would need two fetches and a merge for one value. GPUs don't do that. They require the alignment, and a misaligned vector load is an error (`misaligned address`), not just a slow load.

> [!WARNING]
> `cudaMalloc` returns 256-byte-aligned memory, so `reinterpret_cast<float4*>(p)` is fine. `reinterpret_cast<float4*>(p + 1)` is not.

### Why can't a `float3` load in one 16-byte instruction, even though 12 < 16?

Look at where the elements of a `float3` array start:

| Element | 0 | 1 | 2 | 3 | 4 |
|---|---:|---:|---:|---:|---:|
| Starts at byte | 0 | 12 | 24 | 36 | 48 |
| Multiple of 16? | yes | no | no | no | yes |

- **Alignment.** Only every fourth element starts at a multiple of 16. The rest would be misaligned 16-byte loads.
- **Size.** A 16-byte load would also grab 4 bytes of the next element. For the last element, that's past the end of the array. For a store, it would overwrite the neighbour.

There is no 12-byte load instruction, so the compiler splits a `float3` into three 4-byte loads.

The usual fixes:

- Pad to `float4` and ignore `.w`.
- Store x, y and z as three separate `float` arrays (struct of arrays).

## Why ECC makes it matter more

**ECC (Error-Correcting Code):** bits in memory occasionally flip (heat, noise, cosmic rays). ECC stores a few extra check bits per block of data. On each read it recomputes them, fixes a single flipped bit, and reports a double one.

Where those bits live depends on the memory:

| Memory | Check bits |
|---|---|
| HBM (A100, H100) | separate, set-aside storage |
| GDDR6 (A40) | same memory and bus as your data |

On GDDR, that costs two things:

1. **Capacity.** Part of the memory holds check bits, not data.
2. **Bandwidth.** Every access also moves its check bits over the same bus.

### Where did my 48 GB go?

`cudaGetDeviceProperties` on my A40 reports **44.42 GiB**, not 48.

- **Not units.** 48 GB in decimal is 44.7 GiB, which looks close, but the A40's memory is 48 GiB of physical DRAM: 24 GDDR6 chips of 2 GiB each.
- **ECC.** With ECC on, a slice of that DRAM is reserved for check bits. This is commonly reported as 1/16 on GDDR cards: 48 × 15/16 = 45 GiB.
- **The driver.** The last ~0.6 GiB is kept by the driver and firmware for themselves.

> [!TIP] Check it yourself
> `nvidia-smi -q -d ECC` shows whether ECC is on. On a machine where you're allowed to turn it off, the reported total goes up.

Bandwidth is the part that matters for coalescing. The check bits cover whole blocks, so:

- **Coalesced** access spreads that cost over lots of useful data.
- **Scattered** access pays it on every block it touches. A partial write may even force a read of the old block first.

So uncoalesced access wastes even more on a GDDR GPU with ECC on.

## When is `float4` faster?

A `float4` load moves the same bytes as four `float` loads, and a coalesced warp touches the same sectors either way. So DRAM traffic doesn't change. What changes is **instructions**: one load instead of four, and one address calculation instead of four.

That helps only when memory isn't already the limit:

- **Too few bytes in flight.** From [Part 3](/posts/cuda-fundamentals-part-3/)'s Little's law, the A40 needs about 348 KB on its way at all times. One `float` per thread needs ~87,000 threads to get there; one `float4` needs ~22,000. With a small grid, `float4` can be the difference.
- **Instruction issue is the bottleneck.** Loads, index math and loop overhead all compete for the same issue slots. Fewer instructions leave more for the memory system to stay busy.

It does **nothing** when the kernel already saturates bandwidth with plenty of threads: the bytes still have to cross the same bus.

The costs: the pointer must be 16-byte aligned, the element count must be a multiple of 4 (or you handle the tail separately), and each thread uses more registers.

## How should I lay out my data?

Coalescing is decided by your **data layout**, not just your indexing.

```c
struct Particle { float x, y, z, m; };
Particle p[N];                 // array of structs (AoS)

struct Particles { float *x, *y, *z, *m; };   // struct of arrays (SoA)
```

A kernel that reads only `x`:

- **AoS:** thread *i* reads `p[i].x`, 16 bytes from the next thread's. That's stride 4 → 25% useful.
- **SoA:** thread *i* reads `x[i]`. Stride 1 → 100% useful.

On a CPU, AoS is often better: one thread handles one particle, and all its fields arrive in the same cache line. On a GPU, 32 threads read the *same field* at once, so you want that field contiguous.

Two other ways to break coalescing without noticing:

- **CPU-style chunking.** Thread *t* loops over `a[t*K … t*K + K-1]`. Each thread walks a contiguous chunk, but neighbouring threads are K floats apart: a stride of K. Instead, let thread *t* read `a[t]`, `a[t + total_threads]`, … (a grid-stride loop).
- **The wrong 2D index.** In a row-major matrix, `threadIdx.x` should move along a row (`a[row * width + col]` with `col` from `threadIdx.x`). Swapped, every thread in the warp lands in a different row: a stride of `width`.

Everything above applies to **stores** too. A strided write wastes sectors just like a strided read.

### Example: a KV-cache block

When an LLM generates text, it caches each past token's **key** (K) and **value** (V) vectors. A paged KV cache stores them in fixed-size blocks of, say, 16 tokens. For every new token, decode attention reads all of them for each head:

1. **Scores:** for each past token *t*, a dot product of the query with `K[t]` over `head_dim` (say 128) numbers.
2. **Output:** for each dimension *d*, a weighted sum of `V[t][d]` over all tokens.

Who reads what decides the layout. Lanes of a warp split `head_dim`, so neighbouring lanes read neighbouring dimensions of the same token and head. That dimension must be the **innermost, contiguous** one:

```
per block:   K[head][token][dim]     V[head][token][dim]
```

- **`dim` innermost.** One token's key for one head is 128 fp16 = 256 bytes in a row: 8 full sectors, 100% useful, and 16-byte vector loads (8 halves per lane) work if the block is 16-byte aligned.
- **`head` outermost.** A warp works on one head, so that head's 16 tokens form one contiguous 4 KB chunk instead of being interleaved with other heads.
- **K and V kept apart**, not interleaved per token. Scores read only K, and output reads only V. Interleaved, every K read would pull V bytes into the same sectors for nothing: the AoS mistake again.

The layout that breaks it: `[token][dim][head]`. Neighbouring lanes (neighbouring `dim`) would then be `num_heads` elements apart: a stride, and sectors wasted.

Real kernels go further, for example tiling K so each lane's 16-byte chunks for several tokens sit together. The rule underneath doesn't change: **the index that neighbouring lanes vary must be the contiguous one.**

## Measured on my A40

Setup: N = 2^24 elements (64 MB per array, far bigger than the 6 MB L2), 256 threads per block, every launch timed on its own with CUDA events, median of 20–50 launches, GPU idle (checked with `nvidia-smi`). Spread between best and worst was under 4% in every run.

### What is the real bandwidth ceiling?

A plain coalesced copy (`out[i] = in[i]`) moves 2 × 2^24 × 4 B = 134 MB in 236.5 µs:

$$134.2 \text{ MB} \div 236.5\ \mu\text{s} \approx 567 \text{ GB/s}$$

That's **81% of the 696 GB/s datasheet peak**, and it's the number everything below is compared to. Three different kernels (this copy, the `float` copy and the SoA update) all landed at 567–569 GB/s, so it's the real limit, not a fluke.

### Stride sweep

`out[i] = in[i * stride]`: the read is strided, the write is contiguous. Two bandwidth columns:

- **Effective:** bytes the program asked for (8 B per element) ÷ time.
- **Model:** bytes DRAM must move by sector counting ÷ time. Read: 4 B × min(*s*, 8) per element. Write: 4 B.

| Stride | Median (µs) | Effective GB/s | Model GB/s |
|---:|---:|---:|---:|
| 1 | 236.5 | 567 | 567 |
| 2 | 353.3 | 380 | 570 |
| 4 | 555.0 | 242 | 605 |
| 8 | 1016.8 | 132 | 594 |
| 16 | 1114.1 | 121 | 542 |
| 32 | 1267.7 | 106 | 476 |
| 64 | 1502.2 | 89 | 402 |

**Strides 1–8: sector counting explains everything.** The model column stays flat near 567: DRAM runs at full speed the whole time, it's just moving bytes nobody uses.

**Past stride 8: something else.** The sector count is fixed at 32 per warp, yet the model column falls. What grows is how far apart the accesses are: at stride 64 the input spans 4 GB and one warp spans 8 KB. Likely causes are **TLB misses** (address translations no longer cached) and **DRAM row misses** (DRAM is fastest when accesses stay in one open row of a few KB). I haven't isolated which one.

> [!WARNING] My first run was wrong
> With N = 2^20, stride 1 showed **651 GB/s**. Input and output together were 8 MB, close to the 6 MB L2, so repeated launches were partly served from cache. Make the data much bigger than L2.

### Array of structs vs struct of arrays

```c
struct Particle { float x, y, z, vx, vy, vz; };   // 24 bytes
```

| Kernel | AoS (ms) | SoA (ms) | AoS slower by |
|---|---:|---:|---:|
| Read only `x` | 0.790 | 0.237 | **3.33×** |
| Update all fields (`x += vx * dt`, …) | 1.608 | 1.062 | **1.51×** |

**Read only `x`.** A warp's 32 `x` values are spread over 32 × 24 = 768 bytes: 24 sectors, of which 1/6 is useful. Plus 4 sectors for the write. SoA needs 4 + 4.

$$\text{predicted} = \frac{24 + 4}{4 + 4} = 3.5\times \qquad \text{measured} = 3.33\times$$

In bytes: AoS moves 28 B per particle (the whole struct, plus the write) = 470 MB in 0.790 ms ≈ **595 GB/s**. DRAM is at full speed in both versions. AoS is slower only because it moves 3.5× more bytes.

**Update all fields.** The same 24 sectors are fetched, but now every byte is used. The six loads of `x`, `y`, `z`, `vx`, `vy`, `vz` hit the same sectors, so after the first one they come from L1. What's left is overhead: each AoS load instruction touches 24 sectors instead of 4, and each write fills only 4 bytes of every sector.

> [!IMPORTANT]
> AoS costs you in proportion to how much of the struct you leave unused.

> [!WARNING] Also a wrong first run
> My first AoS/SoA numbers were 3× slower than this, and varied 14% between runs. Another user's job was on the GPU. Always check `nvidia-smi` first.

### `float` vs `float2` vs `float4`

The same 64 MB copy, with one kernel templated on the type and a grid-stride loop:

```c
template <typename T>
__global__ void copy(T* __restrict__ dst, const T* __restrict__ src, int n) {
    for (int i = blockIdx.x * blockDim.x + threadIdx.x; i < n;
         i += gridDim.x * blockDim.x)
        dst[i] = src[i];
}
```

Run twice: with a full grid (one element per thread) and with only **84 blocks** (one per SM).

| Type | Full grid GB/s | 84 blocks GB/s |
|---|---:|---:|
| `float` | 567 | **387** |
| `float2` | 563 | 514 |
| `float4` | 561 | **546** |

**Full grid: all equal.** With 16 million threads there are plenty of requests in flight, so DRAM is the limit. All three move the same bytes over the same bus.

**84 blocks: Little's law.** Now there are only 84 × 256 = 21,504 threads. If each has about one load on its way:

| Type | Bytes in flight ≈ threads × width |
|---|---:|
| `float` | 21,504 × 4 B ≈ 86 KB |
| `float2` | 21,504 × 8 B ≈ 172 KB |
| `float4` | 21,504 × 16 B ≈ 344 KB |

[Part 3](/posts/cuda-fundamentals-part-3/) estimated the A40 needs about 348 KB in flight. `float4` gets there and nearly saturates. `float` gets a quarter of the way, and DRAM sits partly idle.

So the full grid is never slower. The small grid shows **when** vector width matters: when threads are scarce, not when they're plentiful.

86 KB at an assumed 500 ns predicts only ~170 GB/s for `float`, but I measured 387. Did the compiler unroll the loop, giving each thread several loads in flight? The machine code says no:

```
$ cuobjdump -sass ./x | grep LDG
LDG.E.128.CONSTANT R4, [R4.64]    // copy<float4>: 16 bytes
LDG.E.64.CONSTANT  R4, [R4.64]    // copy<float2>:  8 bytes
LDG.E.CONSTANT     R3, [R2.64]    // copy<float>:   4 bytes
```

One load per kernel, so no unrolling, and each vector type really became a single wide load. Turning Little's law around gives the latency the `float` kernel actually saw:

$$\text{latency} \approx \frac{86 \text{ KB}}{387 \text{ GB/s}} \approx 220 \text{ ns}$$

A rough figure, but measured, and well under the 500 ns I'd assumed. At 220 ns, `float4`'s 344 KB could feed far more than DRAM delivers, so it hits the DRAM ceiling instead.

## Questions I hit while benchmarking

### Why did my kernel take no time when it read memory?

```c
float x = p[i].x;   // value never used
```

The compiler only keeps what changes memory. A load whose value is never used changes nothing, so it's deleted (dead-code elimination). I was timing an empty kernel. Every benchmark kernel must **write** its result: `out[i] = p[i].x;`.

To check, look at the machine code: global loads show up as `LDG`, stores as `STG`.

```
cuobjdump -sass ./binary | grep -E "LDG|STG"
```

### What does `__restrict__` mean?

A promise to the compiler: no other pointer in this function touches the same memory. Without it, the compiler must assume `out` and `in` might overlap, so a write to `out` could change `in`, and it has to reload values. With it, the compiler can keep values in registers, reorder loads, and use the read-only cache path for `const` inputs.

You can see it in the machine code above: the loads are `LDG.E…CONSTANT`. The `.CONSTANT` suffix means the read-only path, which the compiler chose because `src` is `const __restrict__`.

It isn't checked. Pass overlapping pointers anyway and you get wrong answers.

### What does `i += gridDim.x * blockDim.x` do?

`gridDim.x * blockDim.x` is the total number of threads. After finishing element `i`, a thread skips over everyone else's elements and takes the next one meant for it:

```
8 threads, 20 elements
round 1:  i =  0  1  2  3  4  5  6  7
round 2:  i =  8  9 10 11 12 13 14 15
round 3:  i = 16 17 18 19
```

Nothing moves to another SM. It's the same thread, later. In every round neighbouring threads still read neighbouring elements, so it stays coalesced, and the same kernel works with any grid size.

### Why compile with `-arch=sm_86`?

Without it, `nvcc` builds for an older default architecture, and the driver recompiles for the A40 when the program starts. A warm-up launch hides that, but building for `sm_86` directly is cleaner.

**References**

- NVIDIA, [CUDA C++ Best Practices Guide](https://docs.nvidia.com/cuda/pdf/CUDA_C_Best_Practices_Guide.pdf): Coalesced Access to Global Memory
- NVIDIA, [CUDA C++ Programming Guide](https://docs.nvidia.com/cuda/pdf/CUDA_C_Programming_Guide.pdf): Built-in Vector Types
- Mike Giles, [CUDA Lecture 2](https://people.maths.ox.ac.uk/gilesm/cuda/lecs/lec2.pdf)
