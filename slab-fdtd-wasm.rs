// SPDX-License-Identifier: MIT
#![no_std]

use core::{f64::consts::PI, panic::PanicInfo};

const CAPACITY: usize = 4096;
static mut STORAGE: [f64; CAPACITY * 5] = [0.0; CAPACITY * 5];

#[link(wasm_import_module = "math")]
extern "C" {
    fn sin(angle: f64) -> f64;
    fn cos(angle: f64) -> f64;
}

#[panic_handler]
fn panic(_: &PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

#[no_mangle]
pub extern "C" fn output() -> *const f64 {
    core::ptr::addr_of!(STORAGE).cast()
}

#[no_mangle]
pub extern "C" fn solve(
    count: usize, padding: usize, slab_cells: usize, steps: usize,
    record_from: usize, source: usize, omega: f64, courant: f64, epsilon: f64,
) -> bool {
    if !(3..=CAPACITY).contains(&count) || padding + slab_cells >= count || source >= count {
        return false;
    }
    let storage = unsafe {
        core::slice::from_raw_parts_mut(core::ptr::addr_of_mut!(STORAGE).cast(), count * 5)
    };
    storage.fill(0.0);
    let (real, rest) = storage.split_at_mut(count);
    let (imaginary, rest) = rest.split_at_mut(count);
    let (electric, rest) = rest.split_at_mut(count);
    let (magnetic, update) = rest.split_at_mut(count);
    update.fill(courant);
    update[padding..padding + slab_cells].fill(courant / epsilon);
    let boundary = (courant - 1.0) / (courant + 1.0);
    let last = count - 1;
    for step in 0..steps {
        let (left, left_inner, right, right_inner) =
            (electric[0], electric[1], electric[last], electric[last - 1]);
        for i in 0..last {
            magnetic[i] += courant * (electric[i + 1] - electric[i]);
        }
        for i in 1..last {
            electric[i] += update[i] * (magnetic[i] - magnetic[i - 1]);
        }
        electric[0] = left_inner + boundary * (electric[1] - left);
        electric[last] = right_inner + boundary * (electric[last - 1] - right);
        let phase = omega * step as f64;
        let drive = unsafe { sin(phase) };
        let ramp = unsafe { sin(PI / 2.0 * (phase / (2.0 * PI * 16.0)).min(1.0)) };
        electric[source] += drive * (ramp * ramp);
        if step >= record_from {
            let in_phase = unsafe { cos(phase) };
            for i in 0..count {
                real[i] += electric[i] * in_phase;
                imaginary[i] += electric[i] * drive;
            }
        }
    }
    true
}
