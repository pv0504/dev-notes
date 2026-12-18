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

This slide explains an important idea: **Not all NVIDIA GPUs are designed for the same kind of computation.** Some GPUs are optimized for scientific computing, while others are optimized for AI, graphics and inference.

Let's understand the terminology first, then the three architectures.

# **1. What is HPC?**

HPC stands for **High-Performance Computing**.

It refers to computationally intensive workloads such as:

- Weather forecasting.
- Physics simulations.
- Molecular dynamics.
- Fluid simulations.
- Scientific numerical calculations.

These workloads often require high numerical precision and substantial computational power.

For example, a scientific simulation might perform millions of calculations using double-precision floating-point numbers.

# **2. What is Double Precision (DP)?**

You already know that C++ has `float` and `double`.

```
float a = 1.234567f;     // 32-bit
double b = 1.234567890123; // 64-bit
```

These correspond to two common floating-point formats:

| Type                    | Precision                          | Storage |
| ----------------------- | ---------------------------------- | ------- |
| FP32 (Single Precision) | Approximately 7 decimal digits     | 4 bytes |
| FP64 (Double Precision) | Approximately 15–16 decimal digits | 8 bytes |

**Why does FP64 matter?**

Suppose you're running a scientific simulation involving millions of numerical calculations.

Small rounding errors can accumulate across many operations. Double precision provides greater numerical accuracy than single precision.

This is why traditional scientific computing workloads often need GPUs with strong FP64 performance.

For example:

**Two types of floating-point computation**

**FP32**

`float x = 3.1415927f;`

32-bit representation, commonly used in general GPU computation.

**FP64**

`double x = 3.141592653589793;`

64-bit representation, useful when higher numerical precision is required.

A GPU's FP64 performance tells us how quickly it can perform double-precision calculations.

A GPU with weak FP64 performance might be excellent at AI inference but not a good choice for certain scientific simulations.

# **3. What are Tensor Cores?**

This is another important term.

We previously discussed CUDA cores, which execute general arithmetic instructions.

**Tensor Cores are specialized hardware units designed to accelerate matrix operations**, particularly matrix multiplication and multiply-accumulate operations.

For example, consider:

\\[ C = A \times B \\]

This operation is fundamental to:

- Neural network training.
- Transformer models.
- Attention mechanisms.
- Deep learning inference.

Tensor Cores accelerate matrix operations using formats such as FP16, BF16, TF32 and FP8, depending on the GPU architecture. Some architectures also support FP64 Tensor Core operations.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://docs.nvidia.com\&sz=32)

NVIDIA Docs+1



Think of the distinction this way:

| CUDA cores                   | Tensor Cores                            |
| ---------------------------- | --------------------------------------- |
| General arithmetic execution | Specialized matrix computation          |
| General-purpose instructions | Highly optimized matrix operations      |
| Used in regular CUDA kernels | Particularly useful for AI/ML workloads |

**Important:** Tensor Cores do not replace CUDA cores. Both exist in modern GPUs and serve different purposes.

# **4. Understanding the three GPU architectures**

Now let's understand the three architecture families mentioned in your slide.

## **A. Ada Lovelace — Compute Capability 8.9**

[NVIDIA L4 Tensor Core GPU](https://images.openai.com/static-rsc-4/_fWiRQuuzkU5XPekcQm9VlHN6aarfUsuq81EPYUSSr-FaBu2PhVxYfk5R7aI7UGT6amorbW45XHhSOaVw2Vjajo0ojfGIMreRSvi06LXpLW2Y5aRa-kjLuBfaE_BZril7hANRmPTcN9VWXVmLsC-93w5bEuteZHgHa-_Z8B-57M?purpose=inline)

[NVIDIA L40 GPU Accelerator | IT Creations](https://images.openai.com/static-rsc-4/20hiSO_aWaFKzzOr7d8DPYFB_uChjBCawcmOJP52a8kU5DnpYblD-nkhxc3e_FCnTIH4ZzHNK5_2P0sXsG7z-4H1lJe220KBjN7N9vB07gQudJ484PuaGk4A4tzKHtvAai3kMFubA5Uw71_Th9x3QoE9oa1FBbdfjMnOsLAHFdk?purpose=inline)

[GPU NVIDIA L40S 48GB GDDR6 PCIe Tăng Tốc Hiệu Suất AI, Giá Tốt](https://images.openai.com/static-rsc-4/h2h8O97xDmNxWxvMfktqNcs6AALxprL8Gxs4yP4B9BhiCUYWhHSJlfwbBObq54qpHp0aPnSyQlmgpgkX6wGeoEfREc-o7QUX3wAoVzCmIkD7J10PCXIGOt0D4WMDHi7VHN3ZcbfSmhsYU3FbbLtdG26hFYik56cnEgI3i5v7CiU?purpose=inline)

6

Examples:

- NVIDIA L4
- NVIDIA L40
- NVIDIA L40S

These GPUs are primarily designed for workloads such as:

- AI inference.
- Graphics rendering.
- Video processing.
- Virtual Desktop Infrastructure (VDI).

What is VDI?

Imagine a company has 1,000 employees who need desktop environments hosted on a central server.

Instead of giving every employee a powerful physical workstation, the company can run virtual desktops on servers and allow employees to access them remotely.

GPUs such as the L4 and L40S can accelerate graphics rendering and other workloads for these virtual environments.

### **Why does the slide say poor DP?**

These GPUs prioritize graphics, AI and inference rather than high-performance double-precision scientific computing.

They have Tensor Cores, which provide substantial performance for lower-precision AI operations, but their FP64 capability is comparatively limited.

For example, the L40S advertises FP16, BF16, FP8 and TF32 Tensor Core performance prominently in its specifications.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://www.nvidia.com\&sz=32)

NVIDIA



**Takeaway:** Ada-based L4/L40/L40S GPUs are suitable for AI inference and graphics, but are not the natural choice for FP64-heavy scientific workloads.

## **B. Hopper — Compute Capability 9.0**

[Nvidia Hopper: Alle Details zur neuen Architektur - ComputerBase](https://images.openai.com/static-rsc-4/b4nqrTdUBN31ON235VA38Z2a1ADvxx0laO31OrDcbIwefZE7lFfwtafw4JLB9G1Oj_Qu-UHFYm_Epncleej2Rx1jCK7j8TN7c_g3BYeBHNohvlw0gq1J73cF-Qrc_yPwxmhYgAjPRLhU7XSoU0JO1QQFc8ZlhWQU2SnULFeKvG8?purpose=inline)

[利润率高达1000%？英伟达发布世界最强GPU H200，性能飙升90%\_芯片_内存_推理](https://images.openai.com/static-rsc-4/xSBJfwH1T5VVm5x_-QSNImcprucpRsTHzW0gx5WPiomYqkNtxi_jCgVGBY676Y_zxdhMkxh6hHBHDfk4IRJ95wC8HH28QU1IAdPaErURxqudcH3hxqSjbfsw1yRWPR1k5ERU-jCpib3KrxfNC68fOv42Q0He1IFUfjas2Tv8SNU?purpose=inline)

[NVIDIA представила HGX H200, ускоритель ИИ на архитектуре Hopper с памятью HBM3e, вдвое быстрее H100](https://images.openai.com/static-rsc-4/cz1GUX8pg1byW-HDikrA4z9ds2P5DkVapwklb2_bOIRsq6kAF-54NlAWQcYIZVDYbybh5xImjVQN189gRnRhBLOIDDtG1Itv1yEvOZEv1FN7Z_Ovz3QZMRIBN435F_SNL_kXFWKZ-ipa8GPq_ov-4ilejwX1e2f_Bbot2t9FO5A?purpose=inline)

6

Examples:

- NVIDIA H100 (2023 product availability)
- NVIDIA H200 (2024)

Hopper is a data-center GPU architecture designed for both AI and scientific computing.

It provides two important capabilities:

**1. Strong FP64 performance**

Unlike the Ada GPUs discussed above, H100 and H200 provide substantial double-precision performance.

For example, NVIDIA specifies the following for the H100 SXM:

| Operation        | Performance    |
| ---------------- | -------------- |
| FP64             | 34 TFLOPS      |
| FP64 Tensor Core | 67 TFLOPS      |
| FP16 Tensor Core | 1,979 TFLOPS\* |
| FP8 Tensor Core  | 3,958 TFLOPS\* |

\*Tensor Core figures include NVIDIA's sparsity-based peak figures. These are different computation modes and should not be compared as equivalent work.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://www.nvidia.com\&sz=32)

NVIDIA+1



**2. Advanced Tensor Cores**

Hopper introduced fourth-generation Tensor Cores with support for additional formats and improved AI computation capabilities.

This makes it useful for both:

- Large-scale AI model training and inference.
- Scientific workloads requiring double precision.

### **What is the difference between H100 and H200?**

Both are based on Hopper (compute capability 9.0).

The H200 is an evolution of the H100, particularly in memory capacity and bandwidth.

| Specification    | H100 SXM  | H200 SXM |
| ---------------- | --------- | -------- |
| GPU memory       | 80 GB     | 141 GB   |
| Memory type      | HBM3      | HBM3e    |
| Memory bandwidth | 3.35 TB/s | 4.8 TB/s |
| Architecture     | Hopper    | Hopper   |

[image](https://www.google.com/s2/favicons?domain=https://www.nvidia.com\&sz=32)

NVIDIA+1

The larger, faster memory helps with workloads involving very large models and datasets.

**Takeaway:** Hopper is designed to provide strong AI performance while retaining strong FP64 capabilities for HPC.

## **C. Blackwell — Compute Capability 10.0 / 10.3**

[GPU Catalogue — 7W · Tujuh Warisan](https://images.openai.com/static-rsc-4/yJ3wxmBmwR-YzUASe11fLWd3hVDm4iVZN8pj0sBxHW-UdAiosqQSm9rxbfDCtQSaa-ryGr8VizFQaOnDBVWnU-osG2kwbq2BLqXqgJsfnRwTONcstgtTTTWq_ssg8Z-dodBwfWjIShXT-twNqE3jzCmv280mZngW540z8rGcQ-M?purpose=inline)

[Nvidia uvádí B200: nejdrsnější AI GPU, které kdy měla, dvakrát větší než předchozí špička - Cnews.cz](https://images.openai.com/static-rsc-4/O1aVHPKQ9LA7mN6_7C8aQXTR3yKMpFJiBXzFSH8a1BLZdeTse8LLrGpFh5g0r5rXFc80cWFCOuaqbEToyKfz70_bSs6BrObbflD8hapndwy31SYG25yfG7HWZKRerhErRmj4tYWUPBGbPWNWiNAKyzQ3-wS_nuoJoUudHoHvyNc?purpose=inline)

[Đường dây buôn lậu chip bị phá, giá máy chủ AI NVIDIA B300 tại Trung Quốc tăng lên 1 triệu USD: Cao gấp đôi tại Mỹ](https://images.openai.com/static-rsc-4/ZGD0BmawgV6QcKfoEFliW8Ck35q_YJ2vNvC0t82eV6EgwgzU0qOpRq-Iuzu7_2QD1Eu0tmJsD-za5RWZXcXH5w9jCrfQ5HkjVRkUjY0AUiQt7UGS8XUwPs_lE4Lj4F4E_qZbeI9kxMrNzf34krVaM0YiOnxKtJzqWk-mZyG-oXM?purpose=inline)

6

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

### **Why does the slide say B300 has poor DP?**

Because B300 is heavily optimized for AI workloads rather than traditional FP64-heavy scientific computing.

Interestingly, the Blackwell B200 and B300 are not identical in this respect. NVIDIA's HGX specifications list substantially different FP64 capabilities for them: 296 TFLOPS for B200 versus 10 TFLOPS for B300.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://www.nvidia.com\&sz=32)

NVIDIA



So, do not assume that every GPU from the same architecture generation has identical performance characteristics.

**Takeaway:** Blackwell focuses heavily on AI throughput, but specific models can make different trade-offs between AI performance and FP64 performance.

# **5. What does Compute Capability mean?**

You will see numbers such as:

- 8.9
- 9.0
- 10.0

These numbers represent **Compute Capability (CC)**.

Compute Capability identifies the hardware features and instructions supported by an NVIDIA GPU. It helps CUDA programmers determine which hardware capabilities are available.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://www.nvidia.com\&sz=32)

NVIDIA Developer



For example:

| Architecture    | Compute Capability | Example GPU |
| --------------- | ------------------ | ----------- |
| Ampere          | 8.6                | A40, A100   |
| Ada Lovelace    | 8.9                | L4, L40S    |
| Hopper          | 9.0                | H100, H200  |
| Blackwell       | 10.0               | B200        |
| Blackwell Ultra | 10.3               | B300        |

One correction to the slide: B300 is listed as **10.3**, not 10.0. The B200 is 10.0.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://www.nvidia.com\&sz=32)

NVIDIA Developer+1



Also, Compute Capability is not a performance ranking. A GPU with CC 10.0 is not necessarily faster than every GPU with CC 9.0 in every workload.

# **6. Putting everything together**

Here is the main comparison:

| Architecture | Primary focus               | FP64 capability  | AI acceleration       |
| ------------ | --------------------------- | ---------------- | --------------------- |
| Ada Lovelace | Graphics, AI inference, VDI | Relatively weak  | Tensor Cores          |
| Hopper       | HPC + AI                    | Strong           | Advanced Tensor Cores |
| Blackwell    | Large-scale AI              | Depends on model | Newer Tensor Cores    |

**One important clarification:** These are broad product-design tendencies, not rules applying identically to every GPU in an architecture family.

Also, NVIDIA generally introduces major GPU architecture generations every few years, but the slide's two-year release cycle is an approximation, not a fixed schedule.

## **7. Relating this to your NVIDIA A40**

Your A40 belongs to an earlier architecture generation: **Ampere (Compute Capability 8.6)**.

It has:

- 84 SMs.
- 10,752 FP32 CUDA cores.
- 48 GB GDDR6 memory.
- Third-generation Tensor Cores.

So when you experiment with CUDA on your A40, you're learning the Ampere execution model.

The basic CUDA concepts such as threads, blocks, warps, SMs and memory hierarchy carry over to Ada, Hopper and Blackwell, although newer architectures introduce additional hardware features.

**The most important thing to remember**

- **FP64:** Important for scientific computing and numerical simulations.
- **Tensor Cores:** Specialized units for accelerating matrix operations, particularly AI workloads.
- **Ada:** Graphics and AI inference oriented.
- **Hopper:** Strong combination of HPC and AI.
- **Blackwell:** Heavily optimized for modern AI workloads, with FP64 capability varying significantly by model.
- **Compute Capability:** Identifies supported GPU hardware features.

Useful references: [NVIDIA GPU Compute Capability List](https://www.nvidia.com/content/cuda/cuda-gpus.html?utm_source=chatgpt.com) and [NVIDIA HGX specifications](https://www.nvidia.com/en-us/data-center/hgx/?utm_source=chatgpt.com).

The key distinction to understand is that **having more AI computational power does not automatically mean having more scientific computing power**. That's why NVIDIA offers different GPU products for different workloads.

This part of the lecture introduces two more GPU categories:

1. **Consumer / Gaming GPUs:** Designed mainly for gaming, graphics, and AI workloads.
2. **Embedded GPUs:** Designed for devices such as robots, autonomous machines, and edge-AI systems.

The important idea is that GPUs are designed differently depending on where and how they will be used.

# **Part 1. Consumer / Gaming GPUs**

[NVIDIA GeForce RTX 5090 - GPU benchmark — Malekal](https://images.openai.com/static-rsc-4/olx5H4CBQwWAlPJnznIIW4TTr5kOhZqstPJ1r7H1fpktZcLSQvZW6vYiWFEnhWGVQ5pm1DlzcDgrB_dWhwS21Hy21p1pD2qAVws0EOhsYI4ZQlj1ozJRrtP0zgJG9rN9F6rT9lgcyYaCCYMXATppI1VJF5DJhMT4erva9Oc8a-E?purpose=inline)

[PNY GeForce RTX 5080 16GB Overclocked Triple Fan - Graphics card - LDLC | Holy Moley](https://images.openai.com/static-rsc-4/5Qpz3u80J4Vv_rCGCqvW40QCWtYNVqd9-gn88wibsfHMDfsZ5XgbV3HuzfX_-GCauTns8hneKRf3aiVtbocH6vHjCEc4PybJQmH-3QdcOJ0zt-pmYBEYDZjMoo4zGjIT3SIpf3dXH3C8Q4MnZU58fbFrIeSa2L7iaQ8d7iAMWME?purpose=inline)

[PNY NVIDIA GeForce RTX 5070 VCG507012TFXPB1 | PC-Canada](https://images.openai.com/static-rsc-4/BJo7gx3zWE_B_fiIJahPwOWno_4G3vci5uqbtGgzCjmS4VUx1U9gZP8_y-8FFvW59ECR-kRUNkBwJzMC9AIXV1Ium3gPmD2bjrjyb6F39S7DbmX8zncQIWm-xs5jbofITo1a_v4P7_5nUDXZWlX9iPesqSdXdBsqyQkL6boUBbo?purpose=inline)

8

The lecture mentions the GeForce RTX 50 series:

- RTX 5060 / 5060 Ti
- RTX 5070 / 5070 Ti
- RTX 5080
- RTX 5090

These belong to NVIDIA's **Blackwell architecture**, with Compute Capability 12.0.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://developer.nvidia.com\&sz=32)

NVIDIA Developer+1



Let's understand why these GPUs are different from HPC GPUs.

## **1. Excellent Single Precision (SP)**

SP stands for **Single Precision**, which means 32-bit floating-point arithmetic (FP32).

For example:

```
float a = 10.5f;
float b = 20.5f;

float c = a + b;
```

Gaming GPUs have many execution resources optimized for FP32 computation.

Why is FP32 important for gaming?

Consider rendering a 3D game.

The GPU needs to calculate:

- Positions of objects.
- Lighting calculations.
- Transformations of vertices.
- Colors of pixels.
- Geometry and other graphics operations.

These calculations are performed millions of times while rendering frames.

FP32 provides a useful balance between numerical precision and computational performance.

## **2. Ray Tracing Support**

[Что такое трассировка лучей, как она устроена и так ли нужна на самом деле / Habr](https://images.openai.com/static-rsc-4/JTVHZaK0IWzYeghntY8YPb6FkaEc6_OB_TGn_V1Zc0rJ45pWdV9St0JLnmWcYy5Vz4UzX4BtrOozuRct3-mjqHHzENCODnPcWIf3zycfjP4RB4DEWkwxGZ93O6RUpDRE-IwI5cG0zpWu5UyUse2fsN5KLcAk2ofG35R0WW1MAco?purpose=inline)

[habr.com](https://habr.com/ru/amp/publications/822641/?utm_source=chatgpt.com)

Ray tracing is a graphics technique that simulates how light interacts with objects.

For example, imagine a game character standing in front of a mirror.

Without ray tracing, reflections might be approximated using simpler graphics techniques.

With ray tracing, the GPU can calculate more realistic:

- Reflections.
- Shadows.
- Lighting.
- Light bouncing between surfaces.

NVIDIA provides dedicated **Ray Tracing Cores** to accelerate these operations.

These are different from ordinary CUDA cores and Tensor Cores.

## **3. Tensor Cores for AI/ML**

Gaming GPUs also contain Tensor Cores.

Why?

Modern games use AI-related techniques such as:

- DLSS (Deep Learning Super Sampling).
- AI-based image reconstruction.
- Frame generation.

Tensor Cores accelerate the matrix operations used by these AI techniques.

They are also useful when running machine learning workloads.

## **4. Why is Double Precision (DP) weaker?**

This is the important trade-off.

Remember:

- FP32 = 32-bit floating-point arithmetic.
- FP64 = 64-bit floating-point arithmetic.

Consumer GPUs dedicate significant hardware resources to graphics, FP32 computation, ray tracing and AI.

They generally provide much lower FP64 throughput than HPC-oriented GPUs.

For example:

| Workload                         | Gaming GPU suitability |
| -------------------------------- | ---------------------- |
| Gaming and rendering             | Excellent              |
| FP32 CUDA computation            | Excellent              |
| Deep learning                    | Very good              |
| AI inference                     | Very good              |
| FP64-heavy scientific simulation | Relatively poor        |

This is not because consumer GPUs cannot execute double-precision instructions. They can, but their FP64 throughput is much lower relative to their FP32 performance.

**The key idea:** Gaming GPUs prioritize graphics and AI performance rather than double-precision scientific computing.

## **5. What does the lecture mean by good for software development?**

This is particularly relevant to your CUDA learning.

Consumer RTX GPUs are useful for software development because they provide:

- CUDA programming support.
- Good FP32 computational performance.
- Tensor Cores for experimenting with AI workloads.
- Ray tracing capabilities.
- Generally more accessible hardware than high-end data-center GPUs.

You can develop and test CUDA kernels on a GeForce GPU without needing an expensive H100 or H200.

However, some advanced features and performance characteristics differ between consumer and data-center GPUs.

# **Part 2. NVIDIA RTX PRO 4000 Blackwell SFF**

[Nvidia introduces compact Blackwell professional graphics cards — RTX Pro 4000 SFF and Pro 2000 GPUs arrive at SIGGRAPH 2025 | Tom's Hardware](https://images.openai.com/static-rsc-4/MnIyNEt9Srsb6O0pgM1po6y9bgHWAxoh_40wI3OuojGn15w8mxDybNTGq58cOoDUA4LFe5g_2FR_DyLp9O8kXz5e2P28K4DEqCxR2tOXqFxJaOWG3ebkvFRT4Xzp7gHuGEd997qdSKYJX5Gz9uVe-gEIpwanLxvLElCeBZDKnbE?purpose=inline)

[tomshardware.com](https://www.tomshardware.com/pc-components/gpus/nvidia-introduces-compact-blackwell-professional-graphics-cards-rtx-pro-4000-sff-and-pro-2000-gpus-launched-at-siggraph-2025?utm_source=chatgpt.com)

The lecturer mentions this as a personal preference.

Let's understand the specifications.

| Specification      | RTX PRO 4000 Blackwell SFF |
| ------------------ | -------------------------- |
| Architecture       | Blackwell                  |
| GPU memory         | 24 GB GDDR7                |
| Memory bandwidth   | 432 GB/s                   |
| Maximum power      | 70 W                       |
| Tensor Cores       | 5th generation             |
| Ray Tracing Cores  | 4th generation             |
| Compute Capability | 12.0                       |

[image](https://www.google.com/s2/favicons?domain=https://www.nvidia.com\&sz=32)

NVIDIA+1

### **What does SFF mean?**

SFF stands for **Small Form Factor**.

It is a compact graphics card designed for smaller workstation systems.

### **Why would someone choose this GPU?**

Three reasons:

1. **Low power consumption:** Maximum power consumption of 70 W.
2. **24 GB VRAM:** Useful for CUDA development, AI experimentation and graphics workloads.
3. **Professional workstation features:** Includes ECC memory and professional graphics capabilities.

It is a workstation GPU, rather than a typical GeForce gaming card.

You can find the official specifications here: [RTX PRO 4000 Blackwell SFF](https://www.nvidia.com/en-us/products/workstations/professional-desktop-gpus/rtx-pro-4000-sff/?utm_source=chatgpt.com).

# **Part 3. Embedded GPUs – NVIDIA Jetson Thor**

Now the lecture moves to another category: embedded GPUs.

[Robotics AI Developer Kits for Students & Educators | NVIDIA Jetson](https://images.openai.com/static-rsc-4/KFc0vt8chpno-pIQ_ymMYc_QWd-LY5vrrbBaGbR5wLftrZOMbRpZc01nWMd1ncvs37O-LD18_7Ayb3d2Hxb8BHloGn8VPSKBfWTxgNvLv_wHCNOMFZe321-3MEzHYzX6u3Oi_ShA87kF_bE-Sjrw7iRgQdDWynz4Cpy_JjC178k?purpose=inline)

[nvidia.com](https://www.nvidia.com/en-gb/autonomous-machines/embedded-systems/jetson/back-to-school/?utm_source=chatgpt.com)

First, what is an embedded system?

An embedded system is a computer designed to perform specific tasks as part of a larger device.

Examples:

- Robots.
- Autonomous vehicles.
- Smart cameras.
- Industrial automation systems.
- Edge-AI devices.

Unlike a typical desktop GPU setup, an embedded system needs to operate within strict limits on power, size and cooling.

This is where NVIDIA Jetson comes in.

## **1. What is NVIDIA Jetson Thor?**

Jetson Thor is an embedded computing platform designed for demanding AI workloads, particularly robotics and physical AI.

It combines:

- ARM CPU.
- NVIDIA Blackwell GPU.
- Tensor Cores.
- Shared system memory.
- Other specialized processing hardware.

Unlike a typical desktop GPU, which is a separate graphics card connected to a CPU, Jetson integrates CPU and GPU resources into a compact computing module.

## **2. Two versions: T4000 and T5000**

[NVIDIA Jetson AGX Thor SOM T4000  – Nvidia Distribution Australia](https://images.openai.com/static-rsc-4/y93bVH3uWV3x8pxDDVXy6s_jrcJJLQIBAQfFyX1W1LOCkfK5bPd-PulnBk-4Hy6P9FKzm1igkJ2-t6WYN6AsVqnZU1zw4aoi9rN04XfrGSL8VnTA8pKKIBVPu2ZgaXKj5aaa0hvAJU6L8BT_o8xZamj301BDtFXM9UVrFPuesO0?purpose=inline)

**Jetson T4000**

Lower configuration

- 1,536 GPU CUDA cores
- 12-core ARM CPU
- 64 GB LPDDR5X
- 40–70 W

[NVIDIA Jetson Thor T5000 Module for Next-Gen Physical AI LN163455 - 900-13834-0080-000 | SCAN UK](https://images.openai.com/static-rsc-4/RGdKUd2EANkPrhTVBKztbw8ecOsUKL_k4FWv9e1JIeIN_1-4-7ki_cDivkqbKDqNZipY0H45gzABnZra-ubwHu-BU4kzeS1oBf1XHHslK3PEqFalZXTL6_pZbN6TBBN7_tfMiYp1DKxVKtKCwwWeXiN_-Dn-nUNhxHa5g2_mMkA?purpose=inline)

**Jetson T5000**

Higher configuration

- 2,560 GPU CUDA cores
- 14-core ARM CPU
- 128 GB LPDDR5X
- 40–130 W

Both GPUs use the Blackwell architecture and fifth-generation Tensor Cores. Both have 273 GB/s memory bandwidth.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://www.nvidia.com\&sz=32)

NVIDIA+1



## **3. Why does Jetson have an ARM CPU?**

Remember our earlier discussion about NVIDIA Grace CPUs.

NVIDIA develops ARM-based CPUs for data-center and embedded systems.

In Jetson Thor:

- ARM CPU handles general-purpose processing and system tasks.
- GPU handles parallel computation.
- Tensor Cores accelerate AI matrix operations.

For example, imagine a robot:

1. Cameras capture images.
2. The CPU manages the system and coordinates incoming data.
3. The GPU processes image data.
4. AI models detect objects and obstacles.
5. The system uses the results to make decisions and control the robot.

All of this can happen on a compact embedded computing platform.

## **4. What is different about its memory?**

This is worth noting because it connects to your earlier learning about host and device memory.

In a typical desktop system:

- CPU uses system RAM.
- GPU uses dedicated VRAM (GDDR7, GDDR6 or HBM).

Jetson Thor uses LPDDR5X system memory within its integrated platform.

The CPU and GPU can access this shared physical memory architecture, rather than relying on a separate desktop-style GPU memory module.

This can reduce the need for explicit data transfers between physically separate CPU and GPU memory systems.

However, memory access still has costs, and synchronization and memory management are still important.

# **4. Putting all the GPU categories together**

Now let's compare the three categories from the lecture.

| Category          | Examples         | Main purpose                              |
| ----------------- | ---------------- | ----------------------------------------- |
| HPC / Data Center | H100, H200, B200 | AI training, scientific computing         |
| Consumer / Gaming | RTX 5060–5090    | Gaming, graphics, AI and CUDA development |
| Embedded          | Jetson Thor      | Robotics, autonomous machines, edge AI    |

The architectural trade-offs are:

| Feature          | HPC GPUs          | Gaming GPUs             | Embedded GPUs              |
| ---------------- | ----------------- | ----------------------- | -------------------------- |
| FP32             | Strong            | Strong                  | Strong, model-dependent    |
| FP64             | Often strong      | Usually relatively weak | Model-dependent            |
| Tensor Cores     | Yes               | Yes                     | Yes                        |
| Ray Tracing      | Model-dependent   | Strong                  | Supported, model-dependent |
| Power efficiency | Depends on system | Varies                  | Major design priority      |
| Memory           | HBM / GDDR        | GDDR                    | LPDDR                      |

## **5. One important point about Compute Capability**

You may notice something interesting:

| GPU          | Compute Capability |
| ------------ | ------------------ |
| RTX 5090     | 12.0               |
| RTX 5080     | 12.0               |
| RTX 5070     | 12.0               |
| RTX 5060     | 12.0               |
| Jetson T5000 | 11.0               |
| Jetson T4000 | 11.0               |

[image](https://www.google.com/s2/favicons?domain=https://developer.nvidia.com\&sz=32)

NVIDIA Developer

Both use Blackwell architecture, but they have different compute capabilities.

This is because Compute Capability identifies a particular GPU implementation's CUDA feature set, not just its broad architecture marketing name.

It is also not a performance ranking.

**What you should remember from these slides:**

- Gaming GPUs prioritize FP32, graphics and AI acceleration, rather than FP64.
- HPC GPUs are designed for demanding scientific and AI workloads.
- Jetson GPUs combine CPU and GPU resources in compact embedded systems.
- Tensor Cores accelerate matrix operations used heavily in AI.
- Compute Capability identifies CUDA hardware features and supported instructions.

Official reference: [NVIDIA Jetson Thor specifications](https://www.nvidia.com/en-gb/autonomous-machines/embedded-systems/jetson-thor?utm_source=chatgpt.com).