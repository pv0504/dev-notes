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

The shape matches: a cliff from stride 1 to 2, then a slow fall. But the measured curve sits **below** the prediction and keeps falling past 8, where the sector count stops changing. So sector counting explains most of the loss, not all of it. I'll test the A40 to see what else is going on.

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

**References**

- NVIDIA, [CUDA C++ Best Practices Guide](https://docs.nvidia.com/cuda/pdf/CUDA_C_Best_Practices_Guide.pdf): Coalesced Access to Global Memory
- NVIDIA, [CUDA C++ Programming Guide](https://docs.nvidia.com/cuda/pdf/CUDA_C_Programming_Guide.pdf): Built-in Vector Types
- Mike Giles, [CUDA Lecture 2](https://people.maths.ox.ac.uk/gilesm/cuda/lecs/lec2.pdf)
