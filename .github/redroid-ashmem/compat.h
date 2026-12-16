/* SPDX-License-Identifier: GPL-2.0 */
/*
 * Lets the Android Common Kernel ashmem driver build as an out-of-tree module
 * on a mainline kernel, for CI runners that boot ReDroid images needing
 * /dev/ashmem.
 */
#ifndef REBROID_ASHMEM_COMPAT_H
#define REBROID_ASHMEM_COMPAT_H

#include <linux/kprobes.h>
#include <linux/mm.h>
#include <linux/version.h>

#if LINUX_VERSION_CODE < KERNEL_VERSION(6, 7, 0)
#error "This port targets kernels with the shrinker_alloc() API (6.7 and later)."
#endif

/* The Android kernel can run with a page size that differs from the ABI's. */
#define __PAGE_ALIGN(x) PAGE_ALIGN(x)

/*
 * Mainline does not export shmem_zero_setup() or kallsyms_lookup_name(). A
 * kprobe on kallsyms_lookup_name reports its address, which then resolves the
 * shmem helper once at load time.
 */
typedef unsigned long (*rebroid_kallsyms_lookup_name_t)(const char *name);
typedef int (*rebroid_shmem_zero_setup_t)(struct vm_area_struct *vma);
static rebroid_shmem_zero_setup_t rebroid_shmem_zero_setup_fn;

static int rebroid_resolve_symbols(void)
{
	struct kprobe probe = { .symbol_name = "kallsyms_lookup_name" };
	rebroid_kallsyms_lookup_name_t lookup;
	int ret = register_kprobe(&probe);

	if (ret < 0)
		return ret;
	lookup = (rebroid_kallsyms_lookup_name_t)probe.addr;
	unregister_kprobe(&probe);
	if (!lookup)
		return -ENOENT;
	rebroid_shmem_zero_setup_fn =
		(rebroid_shmem_zero_setup_t)lookup("shmem_zero_setup");
	return rebroid_shmem_zero_setup_fn ? 0 : -ENOENT;
}

static inline int rebroid_shmem_zero_setup(struct vm_area_struct *vma)
{
	return rebroid_shmem_zero_setup_fn(vma);
}
#define shmem_zero_setup rebroid_shmem_zero_setup

/* shmem_file_setup() takes the VMA flag bitmap since Linux 7.0. */
#if LINUX_VERSION_CODE >= KERNEL_VERSION(7, 0, 0)
static inline vma_flags_t rebroid_vma_flags(vm_flags_t flags)
{
	vma_flags_t result = EMPTY_VMA_FLAGS;

	result.__vma_flags[0] = flags;
	return result;
}
#else
#define rebroid_vma_flags(flags) (flags)
#endif

#endif
