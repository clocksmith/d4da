import { createEnergyComposeRegistry } from "../core/runtime/energy-compose-registry.js";
import { composeFromPriors } from "../core/runtime/compose-from-priors.js";
import { cloneJSON } from "../core/util/helpers.js";

export function createAppEnergyComposeRegistry({ resolveStageBackend, ensureDiffusionComposeProviderLoaded }) {
  const composeInput = (ctx) => ({ ...ctx, priors: cloneJSON(ctx.priors) });
  return createEnergyComposeRegistry({
    backends: {
      heuristic: {
        label: "heuristic (compose-from-priors)",
        compose: (ctx) => composeFromPriors({ ...composeInput(ctx), maxNodes: 8 })
      },
      energy_diffusion: {
        label: "trained diffusion EBRM",
        async compose(ctx) {
          if (resolveStageBackend() !== "doppler") {
            throw new Error("energy_diffusion requires stage_backend=doppler with a configured diffusion compose provider");
          }
          // Profiles declare deterministic filtering, defaults and effect args.
          // Preserve that existing route while sharing the entire task contract.
          if (Array.isArray(ctx.composeProfiles) && ctx.composeProfiles.length) {
            return composeFromPriors({ ...composeInput(ctx), maxNodes: 8 });
          }
          const provider = await ensureDiffusionComposeProviderLoaded();
          return provider.compose(composeInput(ctx));
        }
      }
    }
  });
}
