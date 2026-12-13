const path = require("path");

const apiUrl = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api").replace(/\/+$/, "");
const backendApiUrl = apiUrl.endsWith("/api") ? apiUrl : `${apiUrl}/api`;
const isDev = process.env.NODE_ENV !== "production";

const imageRemotePatterns = [
  ...(isDev
    ? [{
        protocol: "http",
        hostname: "localhost",
      }]
    : []),
  {
    protocol: "https",
    hostname: "res.cloudinary.com",
  },
  {
    protocol: "https",
    hostname: "ui-avatars.com",
  },
  {
    protocol: "https",
    hostname: "lh3.googleusercontent.com",
  },
  {
    protocol: "https",
    hostname: "graph.facebook.com",
  },
  {
    protocol: "https",
    hostname: "platform-lookaside.fbsbx.com",
  },
  {
    protocol: "https",
    hostname: "scontent.xx.fbcdn.net",
  },
  {
    protocol: "https",
    hostname: "images.unsplash.com",
  },
  {
    protocol: "https",
    hostname: "images.pexels.com",
  },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  turbopack: {
    root: path.resolve(__dirname),
  },

  // API Proxy - chuyển /api requests sang Railway backend
  async rewrites() {
    return [
      {
        // Exclude streaming endpoint (handled by its own route)
        source: "/api/ai/ask-stream",
        destination: `${backendApiUrl}/ai/ask-stream`,
      },
      {
        source: "/api/:path*",
        destination: `${backendApiUrl}/:path*`,
      },
    ];
  },

  // Image optimization
  images: {
    remotePatterns: imageRemotePatterns,
    formats: ["image/webp", "image/avif"],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920],
    imageSizes: [16, 32, 48, 64, 96, 128, 256],
    minimumCacheTTL: 60 * 60 * 24 * 7, // 7 days
  },

  // Performance optimizations
  compress: true,
  poweredByHeader: false,
  generateEtags: true,

  // Production optimizations
  productionBrowserSourceMaps: false,

  // Keep dev server memory usage low when navigating many routes
  ...(isDev
    ? {
        onDemandEntries: {
          maxInactiveAge: 60 * 1000,
          pagesBufferLength: 3,
        },
      }
    : {}),

  // Experimental features for better performance
  experimental: {
    optimizeCss: false, // Disabled to reduce build memory usage
    turbopackFileSystemCacheForDev: true,
    optimizePackageImports: [
      "react-icons",
      "react-icons/fi",
      "react-icons/fa",
      "react-icons/fa6",
      "react-icons/hi",
      "react-icons/hi2",
      "react-icons/md",
      "react-icons/bi",
      "react-icons/bs",
      "react-icons/io5",
      "react-icons/ri",
      "react-icons/ai",
      "framer-motion",
      "recharts",
      "three",
    ],
  },

  // HTTP Cache-Control headers
  async headers() {
    return [
      {
        // Static assets của Next.js: cache 1 năm (immutable vì có content hash)
        // Dev chunks cua Turbopack co ten on dinh, nen khong cache trong dev.
        source: "/_next/static/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: isDev
              ? "no-store, max-age=0"
              : "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        // Ảnh trong /public: cache 7 ngày
        source: "/images/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=604800, stale-while-revalidate=86400",
          },
        ],
      },
      {
        // PWA icons: cache 7 ngày
        source: "/icons/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=604800, stale-while-revalidate=86400",
          },
        ],
      },
      {
        // Service Worker: luôn revalidate
        source: "/sw.js",
        headers: [
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
          {
            key: "Pragma",
            value: "no-cache",
          },
          {
            key: "Expires",
            value: "0",
          },
          {
            key: "Service-Worker-Allowed",
            value: "/",
          },
        ],
      },
      {
        // Manifest: cache 1 ngày
        source: "/manifest.webmanifest",
        headers: [
          {
            key: "Cache-Control",
            value: "no-cache, must-revalidate",
          },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
