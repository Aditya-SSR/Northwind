const isProd = process.env.NODE_ENV === "production";

// Heavy assets carry a version suffix in their filename (-v1, ...), so they can be
// cached forever; bump the suffix when one changes.
const immutable = [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }];

/** @type {import('next').NextConfig} */
const nextConfig = {
  compress: true,
  images: {
    formats: ["image/avif", "image/webp"],
    qualities: [75, 80],
  },
  async headers() {
    // In dev keep Next's default (no-cache) so edited assets are always re-fetched.
    if (!isProd) return [];
    return ["models", "textures", "fonts", "cards"].map((dir) => ({
      source: `/${dir}/:path*`,
      headers: immutable,
    }));
  },
};

export default nextConfig;
