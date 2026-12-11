/** @type {import("next").NextConfig} */
export default {
  // One build worker is plenty for an app this small, and keeps memory use low.
  experimental: { cpus: 1 },
};
