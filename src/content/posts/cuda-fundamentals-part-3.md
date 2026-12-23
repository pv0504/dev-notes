---
title: "CUDA Fundamentals, Part 3: The Memory Hierarchy"
description: "An A40 can do 37 trillion operations a second. Vector add gets 0.16% of that. Where does the rest go?"
date: 2026-12-21
category: "Cuda"
tags: ["cuda", "gpu", "memory"]
draft: true
---

*Notes from learning CUDA, Stage 1: GPU architecture. [Part 1](/posts/cuda-fundamentals-threads-blocks-grids-and-the-hardware-underneath/) covered threads, blocks and the hardware. [Part 2](/posts/cuda-fundamentals-part-2/) covered what happens when a warp's threads disagree.*

My first benchmark in Part 2 showed nothing. All three kernels took about 13 µs, whatever the branches did, partly because writing 4 MB of results took longer than the math. Part 2 was about keeping a warp's lanes busy. This part is about what they spend most of their time waiting for: **data**.

Take the simplest kernel there is:

```c
c[i] = a[i] + b[i];
```

Each addition moves 12 bytes: two floats in, one out. An A40 moves at most 696 GB/s:

$$\frac{696 \text{ GB/s}}{12 \text{ bytes}} = 58 \text{ billion additions per second}$$

The same chip can do 37,400 billion. Written perfectly, vector add uses **0.16%** of the GPU's math units. What are the others waiting for, and what can you do about it?

## Why does any chip need a memory hierarchy?

Because no memory is large, fast and cheap at once. So chips stack several: a little fast memory next to the math units, and more, slower memory further away.

![CPU: registers, L1/L2 at 5–12 cycles, L3 at 25–35 cycles, main memory at 200+ cycles. NVIDIA A40: 256 KB of registers and 128 KB of L1/shared memory per SM, 6 MB of L2 shared by 84 SMs, and 48 GB of GDDR6.](/uploads/cuda-memory-ladder.svg)

The stack only helps if programs are predictable, and most are, in two ways:

- **Temporal locality:** data you just used, you'll probably use again. So keep it close.
- **Spatial locality:** if you used one address, you'll probably want its neighbours. So fetch a whole chunk, not one number.

### Isn't a GPU's hierarchy just a smaller copy of the CPU's?

It looks that way until you divide by the number of threads. A full A40 holds 129,024 threads (84 SMs × 1,536):

| A40 memory | Whole chip | Share per thread |
|---|---:|---:|
| Registers | 21.0 MB | 170 bytes |
| L1 / shared memory | 10.5 MB | 85 bytes |
| L2 cache | 6 MB | 48 bytes |

Two surprises:

- **The registers are the biggest memory on the chip**, 3.5× larger than L2. On a CPU they are the smallest. The GPU needs this much because every resident warp keeps its variables in registers, even while it waits. Switching warps therefore saves and loads nothing, which is why it takes only about one cycle (Part 1).
- **No thread has a useful cache of its own.** A CPU thread can keep a megabyte of its working data in cache. A GPU thread gets about 12 floats' worth of L2.

So a CPU cache mostly helps a thread reuse *its own* data over time. On a GPU, the big wins come from **neighbouring threads using the same data at about the same time**. Nearly every rule below follows from that.

## Which memories can my code use?

Six, and the names don't tell you where they are:

![On the chip: registers per thread, shared memory per block, L1, a constant cache and L2. Off the chip: global, constant, texture and local memory. The CPU can reach global, constant and texture memory only.](/uploads/cuda-memory-spaces.svg)

| Memory | You write | Who sees it | Lives until | Size |
|---|---|---|---|---|
| Register | `float x;` | one thread | the thread ends | 256 KB per SM |
| Local | *(the compiler decides)* | one thread | the thread ends | up to 512 KB per thread |
| Shared | `__shared__ float s[256];` | one block | the block ends | 48 KB per block by default |
| Global | `cudaMalloc(...)` | every thread, and the CPU | you free it | 48 GB |
| Constant | `__constant__ float k;` | every thread (read-only), and the CPU | the program ends | 64 KB |
| Texture | texture objects | every thread (read-only), and the CPU | you free it | in device memory |

> [!DETAILS] Four of them in one kernel
> ```c
> __constant__ float scale;           // constant
>
> __global__ void demo(const float* in, float* out) {  // global
>     __shared__ float s[256];        // shared, one per block
>     int t = threadIdx.x;            // register
>     int i = blockIdx.x * blockDim.x + t;   // register
>
>     s[t] = in[i] * scale;           // global → shared
>     __syncthreads();                // wait until s is full
>     out[i] = s[t] + s[blockDim.x - 1 - t];  // another thread's value
> }
> // demo<<<blocks, 256>>>(in, out);
> ```

Now each one, fastest first.

## Registers: can a thread have too many variables?

Ordinary variables live in registers, and using one normally costs no extra time. The catch is that all threads on an SM share one supply of **65,536** registers (4 bytes each).

| Registers per thread | Warps that fit on an SM |
|---:|---:|
| 40 | 48 (the A40's limit) |
| 80 | 25 |
| 255 (the most allowed) | 8 |

Fewer warps means fewer to switch to while others wait for memory. So a kernel with too many live variables can slow down without doing any extra work. This is **register pressure**.

You can cap registers with `-maxrregcount=N`, but variables that no longer fit have to go somewhere. That somewhere is local memory.

## Local memory: why is it the slowest memory with the friendliest name?

> [!WARNING] The name is a trap
> "Local" means **private to one thread**, not **nearby**. Local memory sits in the same off-chip GDDR6 as global memory.

You never ask for it. The compiler uses it in two cases:

1. **Spilling:** the kernel needs more registers than it can have.
2. **An array indexed by a value known only at run time:**

```c
int count[16] = {0};
int bin = in[i] & 15;    // known only at run time
count[bin]++;
```

Why can't `count` stay in registers? Every instruction names its registers when it is compiled: R1, R2, R3. It can't say "register number `bin`". Memory has addresses, so the array goes there. A small array with fixed indices (`v[0]`, `v[1]`, `v[2]`) is no problem, because the compiler turns it into separate variables.

It isn't always a disaster. Local memory goes through L1 and L2, so a small array may never leave the chip. But it competes for that small per-thread share of cache.

> [!TIP] Check it yourself
> Compile with `nvcc -Xptxas -v` and look for `lmem` or a stack size in the output. If neither appears, or it is 0, the kernel uses no local memory.

## Global memory: why does the order of my reads matter?

Global memory is what `cudaMalloc` returns. It is huge and it is slow, and it never sends you a single float:

- The cache is organised in **128-byte lines** (32 floats).
- Data moves in **32-byte sectors** (8 floats), four per line.

**Why 32 bytes?** It's a compromise. Memory chips deliver data in bursts, so asking for 4 bytes costs about as much as asking for 32. But always moving the full 128 bytes would waste most of the trip when you need only one float.

When a warp loads from memory, the hardware merges its 32 requests into as few sectors as it can. This is **coalescing**:

![a[i] aligned: 4 sectors, 100% useful. a[i + 1]: 5 sectors, 80% useful. a[8 * i]: 32 sectors, 12.5% useful.](/uploads/cuda-coalescing-sectors.svg)

The third pattern moves **8× more data** for the same 32 floats. Vector add's 58 billion additions per second would drop to about 7 billion, with no change to the math.

Rule of thumb: **neighbouring threads should read neighbouring addresses.** The order inside the warp doesn't matter, only how many sectors it touches.

### Why does a GPU need so many threads just to read memory?

Bandwidth says how fast data arrives. Latency says how long each request takes. A request to GDDR6 takes hundreds of nanoseconds, and while it is on its way, the memory system can be working on many others. To keep the memory busy, enough requests must be on the way at every moment.

That amount comes from **Little's law**, a rule from queueing theory:

$$\text{bytes in flight} = \text{bandwidth} \times \text{latency}$$

It's the same as a coffee shop. If 2 customers arrive per minute and each stays 30 minutes, there are 60 people inside on average.

For the A40, with an assumed latency of 500 ns:

$$696 \text{ GB/s} \times 500 \text{ ns} = 696 \times 10^9 \times 500 \times 10^{-9} \approx 348{,}000 \text{ bytes} \approx 348 \text{ KB}$$

That is about 2,700 cache lines of 128 bytes that must **always** be on their way. A single thread waiting on a single load keeps only 4 bytes in flight. So how many threads does it take?

| Each thread keeps in flight | Threads needed | Per SM (of 1,536 max) |
|---|---:|---:|
| one `float` (4 bytes) | 348,000 ÷ 4 = 87,000 | about 1,040 |
| one `float4` (16 bytes) | 348,000 ÷ 16 = 21,750 | about 260 |

With one float per thread, you need about two-thirds of all the threads the A40 can hold, only to keep its memory busy. With fewer threads, the memory sits partly idle while every thread waits, and no single thread can go faster.

This is **latency hiding** from Part 1, now with numbers. A warp that is waiting costs nothing, because its registers stay on the chip. So the GPU keeps tens of thousands of threads resident, each waiting on its own load, and together they keep enough bytes on the way.

It also explains the two ways out when you can't have that many threads: let each thread load more at once (`float4`), or have each thread issue several independent loads before using any of them.

### Why can't a single block fill the memory?

A block runs on one SM and has at most 1,024 threads. Turn Little's law around:

$$\text{bandwidth} = \frac{\text{bytes in flight}}{\text{latency}}$$

| Each thread keeps in flight | One block keeps in flight | Bandwidth | Share of 696 GB/s |
|---|---:|---:|---:|
| one `float` (4 bytes) | 4 KB | 4 KB ÷ 500 ns ≈ 8 GB/s | about 1% |
| one `float4` (16 bytes) | 16 KB | 16 KB ÷ 500 ns ≈ 33 GB/s | about 5% |

Meanwhile the other 83 SMs sit idle. More independent loads per thread help a little, but registers and the SM's own path to memory limit how much one SM can keep in flight. **Memory bandwidth needs many SMs, so it needs many blocks.**

This matters for LLM inference. When a model generates text, each new token's attention reads that sequence's whole KV cache. With one block per sequence and head, a single request on a model with 8 KV heads gives only 8 blocks for 84 SMs. So decode-attention kernels split each sequence's KV cache into chunks, one block per chunk, and add a small final step that merges the partial softmax results. This is known as **split-KV** (or Flash-Decoding).

### What is alignment, and when can I get it wrong?

An address is **aligned** when it is a multiple of some size. Two different sizes matter here:

| Aligned to | Why it matters | If you break it |
|---|---|---|
| The **type's** size: 4 for `float`, 16 for `float4` | correctness | an error or wrong data |
| A 32-byte **sector** | speed | one extra sector per warp, as in the `a[i + 1]` picture |

`cudaMalloc` returns addresses aligned to at least 256 bytes, so an ordinary array is safe on both counts. The usual ways to break it:

- **Cutting up one big allocation by hand.** If array A takes the first 12 bytes, a `float4` array can't start at byte 12. Round the offset up to 16.
- **12-byte structs.** Only 1, 2, 4, 8 or 16 byte types load in one instruction. `struct __align__(16) { float x, y, z; }` wastes 4 bytes to get there.
- **2D rows of awkward width.** With 1,000 floats per row, some rows start in the middle of a line. Store 1,024 and ignore the last 24, or let `cudaMallocPitch` choose the padding.

How much does the extra sector cost? You'd expect a fifth of the bandwidth. NVIDIA measured only about a **tenth** on a V100, because neighbouring warps reuse the extra sectors from cache.

### Can two blocks write to the same element?

Not with plain code. CPU cores keep their caches in agreement. A GPU's L1 caches don't do that for ordinary reads and writes, so one SM may keep reading an old value after another has changed it.

Even with perfect caches, `total += mySum` is a read, an add and a write. Two blocks can both read 5 and both write 6, and one update is lost.

- **Many blocks reading** the same data: always fine.
- **Each block writing its own elements**: fine, and what you should aim for.
- **Many blocks updating one value**: use `atomicAdd(&total, mySum)`. It's correct, but slow if thousands of threads pile onto one address.

> [!TIP] A free hint for the compiler
> If a kernel only reads an array, declare it `const float* __restrict__ a`. That promises nothing else writes to it through another pointer, so the compiler can reuse loaded values safely.

## Shared memory: how do I use the fast memory on purpose?

L1 decides for itself what to keep. **Shared memory is the part you control.** You choose what goes in and when, and all threads in the block can read it.

The two come out of the same 128 KB on each SM. If your blocks use 64 KB of shared memory, 64 KB is left for L1. A block can declare up to 48 KB normally. Beyond that, up to 99 KB on an A40, you must allocate it dynamically at launch.

It pays off when **threads in a block need the same data**. Matrix multiplication is the classic case.

### Why is simple matrix multiplication wasteful?

One thread computes one element of C, from a row of A and a column of B:

$$C_{row,\,col} = \sum_{k} A_{row,\,k} \times B_{k,\,col}$$

![Matrix multiplication without shared memory: the thread for C at (row, col) reads the whole of row "row" of A and the whole of column "col" of B.](/uploads/cuda-matmul-without-shared.webp)
*Image: NVIDIA, CUDA C++ Programming Guide, Figure 8*

The code follows the picture directly. A small `Matrix` struct holds the width, height and a pointer to the elements:

> [!DETAILS] The simple kernel
> ```c
> struct Matrix { int width, height, stride; float* elements; };
>
> __global__ void MatMulKernel(Matrix A, Matrix B, Matrix C) {
>     int row = blockIdx.y * blockDim.y + threadIdx.y;
>     int col = blockIdx.x * blockDim.x + threadIdx.x;
>     float sum = 0.0f;
>     for (int e = 0; e < A.width; ++e)           // whole row × whole column
>         sum += A.elements[row * A.width + e]
>              * B.elements[e * B.width + col];
>     C.elements[row * C.width + col] = sum;
> }
> ```

Nothing is wrong with the result. The problem is who asks for what. Take a 16 × 16 block: its 16 threads in one row of C all need the **same row of A**, and its 16 threads in one column all need the **same column of B**. Each of them reads those numbers from global memory on its own.

### How does tiling fix it?

A block of 16 × 16 threads computes one 16 × 16 tile of C, called C<sub>sub</sub>. The yellow strips in the figure are the row of tiles in A and the column of tiles in B that it needs. It walks along them one pair of tiles at a time:

1. **Load:** every thread copies one element of the A tile and one of the B tile into shared memory.
2. **Wait** until the whole block has loaded.
3. **Multiply:** every thread does 16 multiply-adds, reading only shared memory.
4. **Wait** again, so nobody overwrites a tile someone is still reading.

![Matrix multiplication with shared memory: a block computes a BLOCK_SIZE × BLOCK_SIZE tile Csub, using a row of tiles from A (blockRow) and a column of tiles from B (blockCol).](/uploads/cuda-matmul-with-shared.webp)
*Image: NVIDIA, CUDA C++ Programming Guide, Figure 9*

It's like 256 students who each fetch one page from the library and put it on a shared table, instead of each fetching every page.

The code uses three small helpers. `GetSubMatrix(A, r, c)` returns tile (r, c) of A as another `Matrix`: a pointer to its top-left element, 16 × 16 in size, with the **same stride** (row length) as the full matrix. Nothing is copied. `GetElement` and `SetElement` read and write one element of such a tile through that stride. That is why the struct carries `stride` as well as `width`.

> [!DETAILS] The tiled kernel
> ```c
> #define BLOCK_SIZE 16             // widths are multiples of 16
>
> __global__ void MatMulKernel(Matrix A, Matrix B, Matrix C) {
>     int blockRow = blockIdx.y, blockCol = blockIdx.x;
>     int row = threadIdx.y, col = threadIdx.x;   // inside the tile
>     Matrix Csub = GetSubMatrix(C, blockRow, blockCol);
>     float sum = 0.0f;
>
>     for (int m = 0; m < A.width / BLOCK_SIZE; ++m) {
>         Matrix Asub = GetSubMatrix(A, blockRow, m);
>         Matrix Bsub = GetSubMatrix(B, m, blockCol);
>         __shared__ float As[BLOCK_SIZE][BLOCK_SIZE];
>         __shared__ float Bs[BLOCK_SIZE][BLOCK_SIZE];
>
>         As[row][col] = GetElement(Asub, row, col);  // 1. load
>         Bs[row][col] = GetElement(Bsub, row, col);
>         __syncthreads();                            // 2. wait
>         for (int e = 0; e < BLOCK_SIZE; ++e)        // 3. multiply
>             sum += As[row][e] * Bs[e][col];
>         __syncthreads();                            // 4. wait
>     }
>     SetElement(Csub, row, col, sum);
> }
>
> // dim3 block(BLOCK_SIZE, BLOCK_SIZE);
> // dim3 grid(B.width / block.x, A.height / block.y);
> // MatMulKernel<<<grid, block>>>(A, B, C);
> ```

### How much global memory traffic does it save?

Count the floats one block reads from global memory. Take square n × n matrices and 16 × 16 = 256 threads per block.

**Simple version.** Each thread reads a full row of A (n floats) and a full column of B (n floats):

$$256 \text{ threads} \times 2n = 512n \text{ floats per block}$$

**Tiled version.** In one step of the loop, each thread loads one float of A and one of B:

$$256 \text{ threads} \times 2 = 512 \text{ floats per step}$$

To cover a row of length n, it needs n / 16 steps:

$$512 \times \frac{n}{16} = 32n \text{ floats per block}$$

So the traffic falls from 512n to 32n, which is **16× less**. The 16 is the tile width: in the simple version, each value a block needs was fetched by 16 of its threads. In the tiled version, it is fetched once and shared.

With real numbers, n = 1024:

| | Simple | Tiled |
|---|---:|---:|
| Floats per block | 512 × 1024 = 524,288 (2 MB) | 32 × 1024 = 32,768 (128 KB) |
| Blocks in the grid | (1024 / 16)² = 4,096 | 4,096 |
| Floats for the whole grid | 2,147 million (8.6 GB) | 134 million (537 MB) |
| Times each element of A is read | 1,024 | 64 |

A and B together are only 8 MB. Even the tiled version reads each element 64 times, once for each block in the same row of tiles. Bigger tiles would cut that further, at the cost of more shared memory per block.

Don't expect a 16× speedup, though. L1 and L2 were already catching some of the simple version's repeats. Tiling turns that luck into a guarantee.

Vector add gains nothing from this trick. Each value is used once, so there is nothing to share.

### Why can shared memory still be slow?

Because it is 32 small memories side by side, called **banks**. Each serves one 4-byte word at a time, and consecutive words go to consecutive banks.

Think of 32 checkout tills. Send 32 customers to 32 tills and everyone is served in one round. Send them all to one till and it takes 32 rounds. That's a **bank conflict**:

![Stride 1: 1 round. Stride 2: 2 rounds. Stride 32: 32 rounds. Stride 33: 1 round.](/uploads/cuda-shared-memory-banks.svg)

For a stride of `d` words, the number of rounds is gcd(d, 32). That's why every **odd** stride is conflict-free. One exception: if several threads read the **same address**, it isn't a conflict. The bank reads once and broadcasts the value.

The last row of the picture is a real trick. When 32 threads each take a different row of the same **column** in a 32-wide tile, the stride is 32, the worst case. One unused column fixes it:

```c
__shared__ float tile[32][32];       // column access: stride 32, 32 rounds
__shared__ float tile[32][32 + 1];   // column access: stride 33, 1 round
```

NVIDIA's Best Practices Guide measures both ideas on one kernel, multiplying a matrix by its own transpose on a V100:

| Version | Effective bandwidth |
|---|---:|
| Straight from global memory, with strided reads | 12.8 GB/s |
| Tiles in shared memory | 140.2 GB/s |
| Same, plus one padding column | 199.4 GB/s |

The padding column alone is worth 1.4×.

> [!NOTE] Is alignment a problem here too?
> Not for speed. Apart from bank conflicts, shared memory has no penalty for scattered or unaligned patterns. That's why a common trick is to load neighbours from global memory, then rearrange them in shared memory. Each value must still be aligned to its own type's size.

## Constant memory: when is one value cheaper than 32?

Constant memory is 64 KB of read-only data with its own small cache (8 KB) on each SM. The CPU fills it with `cudaMemcpyToSymbol`, and your kernel's arguments travel through it too.

Its cost depends on how many **different** addresses a warp reads:

- `scale`: all 32 threads read one address. It can be as fast as a register, without using one up.
- `table[threadIdx.x]`: 32 addresses, handled one after another. Use global or shared memory instead.

Numbers you know when you compile don't need it. Write `2.0f * x` and the value goes into the instruction itself. Keep the `f`: plain `2.0` is a `double`, and an A40 runs FP64 at 1/64 of its FP32 speed.

### And texture memory?

It's a read-only path to device memory through a cache built for 2D neighbours, with extras like blending between pixels. It's great for images, and you can skip it until you need one. Just don't write to memory while the same kernel reads it as a texture, because the result is undefined.

## So what is the pattern?

Each memory wants something different from a warp:

| Memory | Fast when the 32 threads read | Slow when they read |
|---|---|---|
| Global | **neighbouring** addresses | scattered addresses |
| Shared | **different banks** (or one address) | many words in the same bank |
| Constant | the **same** address | many different addresses |

And choosing where to put something:

- A thread's own scalars → **registers**, automatically.
- Inputs, outputs, anything that must outlive the block → **global**.
- Data that threads in a block reuse or exchange → **shared**.
- A few settings every thread reads → **constant**.
- **Local** is never a choice. If it shows up, find out why.

## What does an A40 measure?

I ran a STREAM-style benchmark on the A40. **Copy** is `b[i] = a[i]`, and **Triad** is `a[i] = b[i] + s * c[i]`. "Size" is the size of each array:

| Size | Copy | Triad | Arrays live in |
|---:|---:|---:|---|
| 1 MB | 694 GB/s | 960 GB/s | L2 |
| 2 MB | 1,050 GB/s | 1,097 GB/s | L2 |
| 4–16 MB | 523–655 GB/s | 543–561 GB/s | partly L2, partly DRAM |
| 32–512 MB | 262–280 GB/s | 264–336 GB/s | DRAM |

The steps follow the hierarchy. Up to 2 MB, every array fits in the 6 MB L2. From 4 MB, a copy's two arrays need 8 MB, more than L2 holds. From 32 MB, nearly every byte comes from GDDR6.

### Why is 1 MB slower than 2 MB, when both fit in L2?

Each kernel launch has a fixed cost of a few microseconds, however little data it moves:

$$\text{time} = \text{fixed cost} + \frac{\text{bytes}}{\text{bandwidth}}$$

Doubling the copy from 1 MB to 2 MB raised the time only from 0.060 ms to 0.080 ms, not to 0.120 ms. Much of the 1 MB time was fixed cost, not data moving, so its GB/s comes out too low. To measure small sizes properly, run the kernel many times between the timer events and divide.

> [!WARNING] My DRAM number is low
> 265–280 GB/s is only about 40% of the 696 GB/s on the spec sheet. Other jobs were sharing the GPU, so I'll treat this as a lower bound until I can retest on an idle GPU.

## Back to the 0.16%

Vector add's math units are waiting for GDDR6, and no clever placement can fix that. Each number is used once, so all 12 bytes have to cross the chip boundary. The kernel is **bandwidth-limited**.

How much work per number would keep the A40 busy? Memory delivers 174 billion floats per second (696 GB/s ÷ 4 bytes), so:

$$\frac{37{,}400 \text{ billion operations/s}}{174 \text{ billion floats/s}} \approx 215 \text{ operations per float}$$

Vector add does one operation for every three floats. Matrix multiplication does about 2n³ operations on 3n² floats, so there is plenty of reuse to find, and tiling is how you find it.

That's the question to ask about any kernel, before you optimise anything: **how many times do I use a number once I've paid to load it?**

### Summary

1. A GPU's caches are tiny per thread. Design for **neighbouring threads sharing data**, not for each thread keeping its own.
2. **Global memory** moves 32-byte sectors. Fill them.
3. **Shared memory** is for reuse within a block. Load, wait, compute, wait, and avoid strides that are multiples of a large power of two.
4. **Constant memory** is for values the whole warp shares.
5. **Local memory** is off-chip, whatever its name says. Check `lmem`.
6. More variables per thread can mean fewer warps on the SM.



*The STREAM results are my own measurements on a shared A40. The other A40 speeds are peak figures calculated from its specifications. The V100 results are NVIDIA's.*

**References**

- Mike Giles, [CUDA Lecture 2](https://people.maths.ox.ac.uk/gilesm/cuda/lecs/lec2.pdf)
- NVIDIA, [CUDA C++ Programming Guide](https://docs.nvidia.com/cuda/pdf/CUDA_C_Programming_Guide.pdf): Memory Hierarchy, Shared Memory and Device Memory Accesses
- NVIDIA, [CUDA C++ Best Practices Guide](https://docs.nvidia.com/cuda/pdf/CUDA_C_Best_Practices_Guide.pdf): Device Memory Spaces
- NVIDIA, [GA102 whitepaper](https://www.nvidia.com/content/PDF/nvidia-ampere-ga-102-gpu-architecture-whitepaper-v2.pdf)
