// SPDX-License-Identifier: Apache-2.0
// One sliding point crossing evenly spaced ridges. No Shaker headers needed.
static double rate, samples, speed, load, cycles;

void shaker_input(int slot, double value) {
    switch (slot) {
    case 0: rate = value; break;
    case 1: samples = value; break;
    case 2: speed = value; break;
    case 3: load = value; break;
    case 32: {
        // Round the number of ridges to make the two-second force periodic.
        double spacing_m = value * 0.001;
        cycles = __builtin_floor(speed * samples / (rate * spacing_m) + 0.5);
        break;
    }
    }
}

double shaker_force(int frame) {
    // A parabolic ridge in the middle half of each period, with no contact
    // in the valley. Force varies as indentation^1.5. The cycle average of
    // this profile is 3*pi/32, so its mean force matches the normal load.
    double phase = frame * cycles / samples;
    double x = 4.0 * (phase - __builtin_floor(phase) - 0.5);
    double depth = 1.0 - x * x;
    if (depth <= 0) return 0;
    return load * (32.0 / (3.0 * 3.141592653589793)) * depth * __builtin_sqrt(depth);
}
