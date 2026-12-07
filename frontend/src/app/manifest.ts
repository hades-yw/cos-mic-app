import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Cos-Mic",
    short_name: "Cos-Mic",
    description: "Tickets, merch and meet & greets for cosplay and fan events.",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#7c3aed",
  };
}
