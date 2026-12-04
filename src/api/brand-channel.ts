import { serializeCookie } from "../lib/supabase/cookies.js";

export function brandChannelCookie(channel: "dtc" | "amazon") {
  return serializeCookie("hommio_channel", channel, {
    path: "/", maxAge: 31_536_000, sameSite: "lax", secure: process.env.NODE_ENV === "production",
  });
}
