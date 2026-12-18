---
title: "NVIDIA-GPU models"
description: "gpu architectures"
date: 2026-12-18
category: "Cuda"
tags: []
draft: true
---

# NVIDIA Grace Hopper

1. What does one module contain?
A high-end GPU module can contain:
- NVIDIA ARM CPU: Handles general-purpose tasks and controls computation.
- One or two GPUs: Perform massive parallel computations.
- HBM (High Bandwidth Memory): Dedicated high-speed memory attached to the GPUs.
- NVLink: A very high-bandwidth connection between the CPU and GPUs.

![image](/uploads/image-11.png)

## What does connecting multiple modules mean?
Now imagine we have several such modules.

Each module has its own CPU and GPU resources.

These modules are connected using additional NVLink interconnects, allowing GPUs across different modules to communicate efficiently.

This is useful for enormous AI workloads where one GPU is not sufficient.

## what is NV link??

## what is PCIe?




> [!NOTE]
> **Not all NVIDIA GPUs are designed for the same kind of computation.** Some GPUs are optimized for scientific computing, while others are optimized for AI, graphics and inference.


## What are Tensor Cores?
This is another important term.

We previously discussed CUDA cores, which execute general arithmetic instructions.

Tensor Cores are specialized hardware units designed to accelerate matrix operations, particularly matrix multiplication and multiply-accumulate operations.

For example, consider:
$$C = A \times B$$

This operation is fundamental to:
- Neural network training.
- Transformer models.
- Attention mechanisms.
- Deep learning inference.
Tensor Cores accelerate matrix operations using formats such as FP16, BF16, TF32 and FP8, depending on the GPU architecture. Some architectures also support FP64 Tensor Core operations

CUDA cores	Tensor Cores
General arithmetic execution	Specialized matrix computation
General-purpose instructions	Highly optimized matrix operations
Used in regular CUDA kernels	Particularly useful for AI/ML workloads
Important: Tensor Cores do not replace CUDA cores. Both exist in modern GPUs and serve different purposes.

## A. Ada Lovelace — Compute Capability 8.9

![image](/uploads/image-12.png)

Examples:
- NVIDIA L4
- NVIDIA L40
- NVIDIA L40S
These GPUs are primarily designed for workloads such as:
- AI inference.
- Graphics rendering.
- Video processing.
- Virtual Desktop Infrastructure (VDI).
## What is VDI?

Imagine a company has 1,000 employees who need desktop environments hosted on a central server.

Instead of giving every employee a powerful physical workstation, the company can run virtual desktops on servers and allow employees to access them remotely.

GPUs such as the L4 and L40S can accelerate graphics rendering and other workloads for these virtual environments.

## Why does the slide say poor DP?

These GPUs prioritize graphics, AI and inference rather than high-performance double-precision scientific computing.

They have Tensor Cores, which provide substantial performance for lower-precision AI operations, but their FP64 capability is comparatively limited.

For example, the L40S advertises FP16, BF16, FP8 and TF32 Tensor Core performance prominently in its specifications. 
NVIDIA


Takeaway: Ada-based L4/L40/L40S GPUs are suitable for AI inference and graphics, but are not the natural choice for FP64-heavy scientific workloads.

## B. Hopper — Compute Capability 9.0



Examples:
- NVIDIA H100 (2023 product availability)
- NVIDIA H200 (2024)
Hopper is a data-center GPU architecture designed for both AI and scientific computing.

It provides two important capabilities:

1. Strong FP64 performance

Unlike the Ada GPUs discussed above, H100 and H200 provide substantial double-precision performance.

For example, NVIDIA specifies the following for the H100 SXM:
Operation	Performance
FP64	34 TFLOPS
FP64 Tensor Core	67 TFLOPS
FP16 Tensor Core	1,979 TFLOPS*
FP8 Tensor Core	3,958 TFLOPS*
*Tensor Core figures include NVIDIA's sparsity-based peak figures. These are different computation modes and should not be compared as equivalent work. 
NVIDIA+1


2. Advanced Tensor Cores

Hopper introduced fourth-generation Tensor Cores with support for additional formats and improved AI computation capabilities.

This makes it useful for both:
- Large-scale AI model training and inference.
- Scientific workloads requiring double precision.
What is the difference between H100 and H200?
Both are based on Hopper (compute capability 9.0).

The H200 is an evolution of the H100, particularly in memory capacity and bandwidth.
Specification	H100 SXM	H200 SXM
GPU memory	80 GB	141 GB
Memory type	HBM3	HBM3e
Memory bandwidth	3.35 TB/s	4.8 TB/s
Architecture	Hopper	Hopper

NVIDIA+1
The larger, faster memory helps with workloads involving very large models and datasets.

Takeaway: Hopper is designed to provide strong AI performance while retaining strong FP64 capabilities for HPC.

## C. Blackwell — Compute Capability 10.0 / 10.3

Examples:
- B100
- B200
- B300
Blackwell is NVIDIA's newer data-center GPU architecture generation.

Its main focus is large-scale AI workloads, including:
- Large Language Model training.
- LLM inference.
- Generative AI.
- Large-scale GPU computing.
Blackwell introduces newer Tensor Cores with support for lower-precision formats, including FP4.

Why is lower precision useful?

Modern AI workloads often do not need every calculation to use FP64 or even FP32.

Using lower-precision formats can:
- Increase computational throughput.
- Reduce memory requirements.
- Improve energy efficiency.
This is particularly important when training and serving large neural networks.
Why does the slide say B300 has poor DP?
Because B300 is heavily optimized for AI workloads rather than traditional FP64-heavy scientific computing.

Interestingly, the Blackwell B200 and B300 are not identical in this respect. NVIDIA's HGX specifications list substantially different FP64 capabilities for them: 296 TFLOPS for B200 versus 10 TFLOPS for B300. 
NVIDIA


So, do not assume that every GPU from the same architecture generation has identical performance characteristics.

Takeaway: Blackwell focuses heavily on AI throughput, but specific models can make different trade-offs between AI performance and FP64 performance.
5. What does Compute Capability mean?
You will see numbers such as:
- 8.9
- 9.0
- 10.0
These numbers represent Compute Capability (CC).

Compute Capability identifies the hardware features and instructions supported by an NVIDIA GPU. It helps CUDA programmers determine which hardware capabilities are available

5. What does Compute Capability mean?
You will see numbers such as:
- 8.9
- 9.0
- 10.0
These numbers represent Compute Capability (CC).

Compute Capability identifies the hardware features and instructions supported by an NVIDIA GPU. It helps CUDA programmers determine which hardware capabilities are available. 
NVIDIA Developer


For example:
Architecture	Compute Capability	Example GPU
Ampere	8.6	A40, A100
Ada Lovelace	8.9	L4, L40S
Hopper	9.0	H100, H200
Blackwell	10.0	B200
Blackwell Ultra	10.3	B300
One correction to the slide: B300 is listed as 10.3, not 10.0. The B200 is 10.0. 
NVIDIA Developer+1


Also, Compute Capability is not a performance ranking. A GPU with CC 10.0 is not necessarily faster than every GPU with CC 9.0 in every workload.
6. Putting everything together
Here is the main comparison:
Architecture	Primary focus	FP64 capability	AI acceleration
Ada Lovelace	Graphics, AI inference, VDI	Relatively weak	Tensor Cores
Hopper	HPC + AI	Strong	Advanced Tensor Cores
Blackwell	Large-scale AI	Depends on model	Newer Tensor Cores
One important clarification: These are broad product-design tendencies, not rules applying identically to every GPU in an architecture family.

Also, NVIDIA generally introduces major GPU architecture generations every few years, but the slide's two-year release cycle is an approximation, not a fixed schedule.
7. Relating this to your NVIDIA A40
Your A40 belongs to an earlier architecture generation: Ampere (Compute Capability 8.6).

It has:
- 84 SMs.
- 10,752 FP32 CUDA cores.
- 48 GB GDDR6 memory.
- Third-generation Tensor Cores.
So when you experiment with CUDA on your A40, you're learning the Ampere execution model.

The basic CUDA concepts such as threads, blocks, warps, SMs and memory hierarchy carry over to Ada, Hopper and Blackwell, although newer architectures introduce additional hardware features.
