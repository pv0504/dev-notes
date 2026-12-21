---
title: "CUDA Fundamentals, Part 2: Warp Divergence and Predication"
description: "Two branches split the work in half. Why can one cost twice as much?"
date: 2026-12-20
category: "Cuda"
tags: ["cuda", "gpu", "warps"]
draft: true
---

*Notes from learning CUDA, Stage 1: GPU architecture. [Part 1](/posts/cuda-fundamentals-threads-blocks-grids-and-the-hardware-underneath/) covered threads, blocks, grids and the hardware underneath.*

Both of these send half of a block's threads each way:

```c
if (threadIdx.x % 2 == 0)        { /* path A */ } else { /* path B */ }
if ((threadIdx.x / 32) % 2 == 0) { /* path A */ } else { /* path B */ }
```

When the paths do real work, the first can take about twice as long as the second. Same threads, same split. Why?

This post answers it with a few smaller questions.

## Why can an `if` make a warp twice as slow?

### What does the GPU actually run: a thread or a warp?

A block is split into **warps** of 32 consecutive threads: 0–31, 32–63, and so on. A warp issues **one instruction at a time** for all its lanes. (A lane is one thread's slot in the warp.) This is **SIMT**: Single Instruction, Multiple Threads.

So the real question is: what happens when one instruction stream meets an `if` that its lanes disagree on?

### What happens when an `if` splits a warp?

The warp can't be in two places at once. It runs **path A with B's lanes switched off**, then **path B with A's lanes switched off**. This is **divergence**.

> [!IMPORTANT] Cost of a diverged branch
> time(A) + time(B), not max(A, B).

If no lane of a warp takes a path, the warp skips that path completely.

### Does it matter which threads take the branch?

Yes, and that is the whole puzzle. Divergence happens **per warp, not per block**.

![With threadIdx.x % 2, every warp runs path A with odd lanes idle, then path B with even lanes idle: two steps. With (threadIdx.x / 32) % 2, each warp runs one path in one step.](/uploads/cuda-divergence-lanes.svg)

- With `% 2`, every warp has both even and odd lanes, so **every warp runs both paths**.
- With `/ 32 % 2`, all 32 lanes of a warp get the same answer, so **each warp runs one path**.

Rule of thumb: arrange conditions so **whole warps choose the same side**.

### Why are some branches almost free?

For short bodies, the compiler often removes the jump entirely. This is **predication**. Every instruction is issued to the whole warp, and each lane holds a 1-bit **predicate**. Lanes whose predicate is false do nothing for that instruction: no operand reads, no address math, no writes.

Take the bounds check in vector add:

```c
if (idx < n) c[idx] = a[idx] + b[idx];
```

You might expect every instruction to be guarded. nvcc usually does something simpler: it predicates a single `EXIT`.

<!-- TODO: replace with real `cuobjdump -sass` output from the A40 (sm_86). -->

```text
ISETP.GE.AND P0, PT, idx, n, PT   // P0 = (idx >= n), one bit per lane
@P0 EXIT                          // lanes past the end finish here
...                               // loads, add, store: no predicate needed
```

**Why this avoids divergence:** divergence means lanes want to be at *different places in the program*. A predicated instruction has no jump, so every lane stays at the same instruction. The predicate decides **whose result counts**, never **where the warp goes next**.

**What it costs:** switched-off lanes still use up the issue slot, and for an `if/else` both bodies are always issued. So the compiler predicates only **small** bodies, where a few wasted slots cost less than a jump and a re-join.

> [!TIP] Check it yourself
> `cuobjdump -sass your_binary` prints the machine code. `@P0` or `@!P0` in front of an instruction means it is predicated; `BRA` is a real branch. Compile with `-arch=sm_86` (or your GPU's) so you see the code that actually runs.

### Didn't Volta get rid of divergence?

> [!WARNING] A common misreading
> Since Volta, each thread has its own program counter. That does **not** mean divergence is gone.

| | Pre-Volta | Volta and later |
|---|---|---|
| Program counter | One per warp | One per thread |
| Running paths A and B | All of A, then all of B | Can **interleave** A and B |
| Re-joining | Guaranteed after the branch | **Not guaranteed** |

Threads still share one instruction issue per warp. At any moment, only lanes at the **same** program counter execute together. Divergence still runs the paths one after another. What changed is the order they may run in, and when the lanes come back together.

![Pre-Volta runs all of path A, then all of path B, then re-joins. Volta and later can interleave parts of A and B, and lanes re-join only at __syncwarp().](/uploads/cuda-volta-scheduling.svg)

*Each row is one group of lanes. Time runs left to right, and only one group issues at a time.*

> [!DETAILS] Why did NVIDIA change it?
> Correctness. Here is a simple spin lock built on `atomicCAS` (compare-and-swap):
>
> ```c
> __device__ int lock = 0;               // 0 = free, 1 = taken
>
> __global__ void increment(int* counter) {
>     while (atomicCAS(&lock, 0, 1) != 0) { }   // spin until we flip 0 → 1
>     *counter += 1;                            // critical section: one thread at a time
>     __threadfence();                          // make the write visible first
>     atomicExch(&lock, 0);                     // release the lock
> }
> ```
>
> `atomicCAS(&lock, 0, 1)` sets `lock` to 1 only if it is 0, and returns the old value. Within a warp, at most **one** lane wins and leaves the loop. The others lose and keep spinning.
>
> - **Pre-Volta:** the warp has one program counter, so it runs one path at a time. If it keeps running the spinning lanes, the winner never gets to release the lock. The spinners wait for the winner to release the lock, and the winner waits at the re-join point for the spinners: **deadlock**.
> - **Volta and later:** each thread has its own program counter, so the scheduler eventually runs the winner. It releases the lock, the next lane wins, and every lane finishes.
>
> This is only a demo. For a real counter, use `atomicAdd(counter, 1)`: one instruction, no lock.

**The catch:** lanes aren't guaranteed to re-join after a branch. If lanes pass data through shared memory, call `__syncwarp()` before a lane reads what another lane wrote. Warp shuffles (`__shfl_sync`) take a lane mask and wait for those lanes themselves, so they don't need it.

### Back to the puzzle

The `% 2` version splits every warp, so every warp issues both paths: A + B. The `/ 32` version gives all lanes of a warp the same answer, so each warp issues only one path. Same threads, same split, half the issued instructions.

If the bodies are tiny, you may see no difference at all: the compiler has predicated both paths.

### Does it hold up on a real GPU?

I timed three kernels on an NVIDIA A40: 1,048,576 threads, 256 per block. Each path is a 256-step loop of integer math, different on each side, so the compiler can't predicate it away or merge the two paths.

```c
// path A: x = x * 1664525 + 1013904223          (256 times)
// path B: x = (x ^ (x >> 13)) * 22695477 + 1    (256 times)

no_branch:    path A
whole_warp:   if ((i / 32) % 2 == 0) path A; else path B;
alternating:  if (i % 2 == 0)        path A; else path B;
```

> [!DETAILS] Full benchmark code
> Build and run: `nvcc -O3 -arch=sm_86 divergence_benchmark.cu -o divergence && ./divergence`
>
> ```c title="divergence_benchmark.cu"
> #include <cuda_runtime.h>
>
> #include <cstdio>
> #include <cstdlib>
> #include <cstdint>
>
> #define CUDA_CHECK(call)                                                     \
>     do {                                                                     \
>         cudaError_t error = (call);                                          \
>         if (error != cudaSuccess) {                                          \
>             std::fprintf(stderr, "%s:%d: CUDA error: %s\n",                  \
>                          __FILE__, __LINE__, cudaGetErrorString(error));      \
>             std::exit(EXIT_FAILURE);                                         \
>         }                                                                    \
>     } while (0)
>
> constexpr int ITERATIONS = 256;
>
> __global__ void divergent_kernel(unsigned int* output, int N) {
>     int i = blockIdx.x * blockDim.x + threadIdx.x;
>     if (i >= N) return;
>
>     unsigned int x = static_cast<unsigned int>(i) + 1u;
>
>     if (i % 2 == 0) {
>         #pragma unroll 1
>         for (int k = 0; k < ITERATIONS; ++k) {
>             x = x * 1664525u + 1013904223u;
>         }
>     } else {
>         #pragma unroll 1
>         for (int k = 0; k < ITERATIONS; ++k) {
>             x = (x ^ (x >> 13)) * 22695477u + 1u;
>         }
>     }
>
>     output[i] = x;
> }
>
> __global__ void warp_uniform_kernel(unsigned int* output, int N) {
>     int i = blockIdx.x * blockDim.x + threadIdx.x;
>     if (i >= N) return;
>
>     unsigned int x = static_cast<unsigned int>(i) + 1u;
>
>     if ((i / 32) % 2 == 0) {
>         #pragma unroll 1
>         for (int k = 0; k < ITERATIONS; ++k) {
>             x = x * 1664525u + 1013904223u;
>         }
>     } else {
>         #pragma unroll 1
>         for (int k = 0; k < ITERATIONS; ++k) {
>             x = (x ^ (x >> 13)) * 22695477u + 1u;
>         }
>     }
>
>     output[i] = x;
> }
>
> __global__ void no_branch_kernel(unsigned int* output, int N) {
>     int i = blockIdx.x * blockDim.x + threadIdx.x;
>     if (i >= N) return;
>
>     unsigned int x = static_cast<unsigned int>(i) + 1u;
>
>     #pragma unroll 1
>     for (int k = 0; k < ITERATIONS; ++k) {
>         x = x * 1664525u + 1013904223u;
>     }
>
>     output[i] = x;
> }
>
> __global__ void empty_kernel() {
> }
>
> float measure_kernel(
>     void (*kernel)(unsigned int*, int),
>     unsigned int* output,
>     int N,
>     int gridSize,
>     int blockSize,
>     cudaEvent_t start,
>     cudaEvent_t stop
> ) {
>     constexpr int RUNS = 5;
>
>     // Warm up the kernel before measuring.
>     kernel<<<gridSize, blockSize>>>(output, N);
>     CUDA_CHECK(cudaGetLastError());
>     CUDA_CHECK(cudaDeviceSynchronize());
>
>     float totalMilliseconds = 0.0f;
>
>     for (int run = 0; run < RUNS; ++run) {
>         CUDA_CHECK(cudaEventRecord(start));
>         kernel<<<gridSize, blockSize>>>(output, N);
>         CUDA_CHECK(cudaGetLastError());
>         CUDA_CHECK(cudaEventRecord(stop));
>         CUDA_CHECK(cudaEventSynchronize(stop));
>
>         float milliseconds = 0.0f;
>         CUDA_CHECK(cudaEventElapsedTime(&milliseconds, start, stop));
>         totalMilliseconds += milliseconds;
>     }
>
>     return totalMilliseconds / RUNS;
> }
>
> int main() {
>     // 1 << 20 means 1,048,576 elements (about 4 MiB of output).
>     constexpr int N = 1 << 20;
>     constexpr int blockSize = 256;
>     const int gridSize = (N + blockSize - 1) / blockSize;
>     const size_t bytes = static_cast<size_t>(N) * sizeof(unsigned int);
>
>     unsigned int* deviceOutput = nullptr;
>     CUDA_CHECK(cudaMalloc(&deviceOutput, bytes));
>
>     cudaEvent_t start, stop;
>     CUDA_CHECK(cudaEventCreate(&start));
>     CUDA_CHECK(cudaEventCreate(&stop));
>
>     empty_kernel<<<1, 1>>>();
>     CUDA_CHECK(cudaGetLastError());
>     CUDA_CHECK(cudaDeviceSynchronize());
>
>
>     float noBranchMs = measure_kernel(
>         no_branch_kernel, deviceOutput, N, gridSize, blockSize, start, stop);
>
>     float divergentMs = measure_kernel(
>         divergent_kernel, deviceOutput, N, gridSize, blockSize, start, stop);
>
>     float warpUniformMs = measure_kernel(
>         warp_uniform_kernel, deviceOutput, N, gridSize, blockSize, start, stop);
>
>     std::printf("No-branch kernel:       %.3f ms\n", noBranchMs);
>     std::printf("Alternating-thread path: %.3f ms\n", divergentMs);
>     std::printf("Whole-warp path:         %.3f ms\n", warpUniformMs);
>
>     CUDA_CHECK(cudaEventDestroy(start));
>     CUDA_CHECK(cudaEventDestroy(stop));
>     CUDA_CHECK(cudaFree(deviceOutput));
>
>     return 0;
> }
> ```

One warm-up launch, then the average of 5 timed runs:

| Kernel | Time | vs. no branch |
|---|---:|---:|
| No branch (path A only) | 0.070 ms | 1.0× |
| Whole warp, `(i / 32) % 2` | 0.099 ms | 1.4× |
| Alternating, `i % 2` | 0.183 ms | 2.6× |

- **Alternating vs whole warp: 1.85×**, close to the 2× the puzzle predicts.
- **Why isn't whole warp as fast as no branch?** Path B has more instructions than path A (a shift, an XOR and a multiply-add, against one multiply-add). Half the warps run the heavier path B. That's extra work, not divergence.
- **Does A + B add up?** Path A alone is 0.070 ms. Whole warp is the average of A and B, so B ≈ 0.128 ms. Divergence predicts A + B ≈ 0.198 ms, and the alternating kernel measured 0.183 ms. Close.

> [!NOTE] My first attempt showed nothing
> My first version used one multiply on each side. All three kernels took the same ~13 µs: the compiler had predicated the tiny bodies, and writing 4 MB to memory took longer than the math anyway. The first kernel launched also took 4.6 ms, which was one-time setup, not divergence. Heavy bodies and a warm-up launch fixed both.


### Summary

1. Divergence happens **within a warp** and costs the **sum** of both paths.
2. Arrange conditions so **whole warps** choose together.
3. **Small** branches are usually **predicated**: no jump, so no divergence, just a few idle slots.
4. Since Volta, divergence **still exists**. Paths may interleave and **aren't guaranteed** to re-join, so use `__syncwarp()` when lanes share data through memory.

*References: NVIDIA CUDA C++ Best Practices Guide, chapter 13 (Control Flow); CUDA Programming Guide, SIMT Architecture.*
