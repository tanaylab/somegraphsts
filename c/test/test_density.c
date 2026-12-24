// The native tests of somegraphs_points_density_f32. With --print, also print the bit patterns of the densities of
// each of the fixed determinism inputs (see determinism_inputs.h), for comparing with the WebAssembly build.
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../src/somegraphs.h"
#include "determinism_inputs.h"

static int n_failures = 0;

static void expect(const char *name, int is_true) {
    if (!is_true) {
        fprintf(stderr, "FAIL %s\n", name);
        n_failures += 1;
    }
}

// The densities of points, in a workspace of their size.
static void densities_of(const float *xs, const float *ys, unsigned n_points, float *densities) {
    void *workspace = malloc(somegraphs_points_density_workspace_size(n_points));
    somegraphs_points_density_f32(xs, ys, n_points, workspace, densities);
    free(workspace);
}

int main(int argc, char **argv) {
    float none[1] = {-1.0F};
    densities_of(none, none, 0, none);
    expect("no points write nothing", none[0] == -1.0F);

    const float one_x[1] = {3.0F};
    const float one_y[1] = {-2.0F};
    float one[1];
    densities_of(one_x, one_y, 1, one);
    expect("one point has 1", one[0] == 1.0F);

    const float same_xs[4] = {5.0F, 5.0F, 5.0F, 5.0F};
    const float same_ys[4] = {1.0F, 1.0F, 1.0F, 1.0F};
    float same[4];
    densities_of(same_xs, same_ys, 4, same);
    expect("points in one place have 1", same[0] == 1.0F && same[1] == 1.0F && same[2] == 1.0F && same[3] == 1.0F);

    const float mirrored_xs[2] = {-1.0F, 1.0F};
    const float mirrored_ys[2] = {0.0F, 0.0F};
    float mirrored[2];
    densities_of(mirrored_xs, mirrored_ys, 2, mirrored);
    expect("mirrored points have about the same density",
           mirrored[0] > 0.999F && mirrored[1] > 0.999F && mirrored[0] <= 1.0F && mirrored[1] <= 1.0F);

    const float cluster_xs[6] = {0.0F, 0.1F, -0.1F, 0.0F, 0.0F, 10.0F};
    const float cluster_ys[6] = {0.0F, 0.0F, 0.0F, 0.1F, -0.1F, 10.0F};
    float cluster[6];
    densities_of(cluster_xs, cluster_ys, 6, cluster);
    expect("the center of a cluster has 1", cluster[0] == 1.0F);
    expect("the edge of a cluster is less dense than its center", cluster[1] < cluster[0] && cluster[1] > 0.5F);
    expect("a far point is less dense than a cluster", cluster[5] < cluster[1] && cluster[5] > 0.0F);

    const float line_xs[5] = {1.0F, 2.0F, 3.0F, 4.0F, 5.0F};
    const float line_ys[5] = {7.0F, 7.0F, 7.0F, 7.0F, 7.0F};
    float line[5];
    densities_of(line_xs, line_ys, 5, line);
    expect("the middle of a line is the densest", line[2] == 1.0F && line[1] < 1.0F && line[0] < line[1]);

    // A tight cluster and a point so far that the bandwidth is a tiny fraction of a bin, and the far point is at the
    // last bin.
    float tight_xs[101];
    float tight_ys[101];
    for (unsigned point = 0; point < 100; point += 1) {
        unsigned column = point % 10U;
        unsigned row = point / 10U;
        tight_xs[point] = 0.001F * (float)column;
        tight_ys[point] = 0.001F * (float)row;
    }
    tight_xs[100] = 1e15F;
    tight_ys[100] = 1e15F;
    float tight[101];
    densities_of(tight_xs, tight_ys, 101, tight);
    expect("a tight cluster has 1", tight[0] == 1.0F && tight[99] == 1.0F);
    expect("a very far point has the density of 1 point", tight[100] > 0.005F && tight[100] < 0.05F);

    if (argc > 1 && strcmp(argv[1], "--print") == 0) {
        float values[2 * DETERMINISM_MAX_VALUES];
        float densities[DETERMINISM_MAX_VALUES];
        for (unsigned n_points = 0; n_points <= DETERMINISM_MAX_VALUES; n_points += DETERMINISM_STEP) {
            determinism_inputs(values, 2 * n_points);
            densities_of(values, values + n_points, n_points, densities);
            printf("%u", n_points);
            for (unsigned point = 0; point < n_points; point += 1) {
                uint32_t bits;
                memcpy(&bits, &densities[point], sizeof(bits));
                printf(" %08x", bits);
            }
            printf("\n");
        }
    }

    if (n_failures == 0 && argc == 1) {
        printf("all tests passed\n");
    }
    return n_failures == 0 ? 0 : 1;
}
