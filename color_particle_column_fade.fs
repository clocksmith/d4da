#ifdef GL_ES
precision mediump float;
#endif

uniform vec2 u_resolution;
// uniform vec2 u_mouse;
uniform float u_time; // Kept, but not used in current static version

// --- Configuration ---
#define N_COLUMNS 500.0
#define NUM_FADE_CURVES 7 // We will define 7 curves

// --- Random Function ---
float random (in vec2 st) {
    return fract(sin(dot(st.xy,
                         vec2(12.9898,78.233)))
                * 43758.5453123);
}

// --- Helper to get a pseudo-random color ---
vec3 randomRGB(vec2 seed_base) {
    float r = random(seed_base + vec2(0.1, 0.7));
    float g = random(seed_base + vec2(0.3, 0.2));
    float b = random(seed_base + vec2(0.5, 0.9));
    return vec3(r, g, b);
}

void main() {
    vec2 uv = gl_FragCoord.xy / u_resolution.xy;

    // --- 1. Random Color Per Particle (Pixel) ---
    vec2 color_seed = uv; // Static colors. For animation: uv + u_time * 0.01;
    vec3 particleColor = randomRGB(color_seed);

    // --- 2. Column Definition ---
    float column_id_float = floor(uv.x * N_COLUMNS);

    // --- 3. Opacity Fade with Randomly Selected Curve Per Column ---
    float fade_control_y = uv.y;
    float calculated_alpha = 0.0;

    // Generate a random curve type for this column
    vec2 curve_seed = vec2(column_id_float + 0.5, (column_id_float + 0.5) * 0.33);
    // For time-varying curve choices: vec2(column_id_float + 0.5, (column_id_float + 0.5) * 0.33 + u_time * 0.001);
    float random_value_for_curve = random(curve_seed);
    int curve_type = int(floor(random_value_for_curve * float(NUM_FADE_CURVES)));

    // --- Define Exponents for each curve type in an array ---
    // NUM_FADE_CURVES is 7, so array indices are 0 through 6.
    float exponents[NUM_FADE_CURVES]; // The preprocessor replaces NUM_FADE_CURVES with 7
                                       // So this becomes 'float exponents[7];'
    exponents[0] = 0.48;
    exponents[1] = 0.49;
    exponents[2] = 0.5;
    exponents[3] = 0.51;
    exponents[4] = 0.52;
    exponents[5] = 0.53;
    exponents[6] = 0.54;

    // --- Calculate alpha without if statements using a loop ---
    // calculated_alpha was initialized to 0.0 above

    // Loop must conform to GLSL ES 1.00 rules if targeting WebGL1.
    // 'i < NUM_FADE_CURVES' is fine as NUM_FADE_CURVES is a const int after preprocessing.
    for (int i = 0; i < NUM_FADE_CURVES; ++i) {
        // Selector: 1.0 if i == curve_type, 0.0 otherwise
        float selector = 1.0 - step(0.001, abs(float(curve_type) - float(i)));
        
        // Get the exponent for the curve 'i'
        float current_exponent = exponents[i]; // Indexing array with loop variable
        
        // Calculate alpha for this curve and apply selector
        calculated_alpha += (1.0 - pow(fade_control_y, current_exponent)) * selector;
    }

    float final_alpha = clamp(calculated_alpha, 0.0, 1.0);
    gl_FragColor = vec4(particleColor, final_alpha);
}