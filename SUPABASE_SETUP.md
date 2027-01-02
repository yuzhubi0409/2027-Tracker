# Set up cloud sync for the practice tracker

The tracker stores daily ballet and coding totals in Supabase so the same account can use them on multiple devices. The table is protected by row-level security: signed-in users can only read and change their own rows.

1. Create a Supabase project at [supabase.com](https://supabase.com/).
2. In the project's **SQL Editor**, open a new query, paste in [`supabase-setup.sql`](supabase-setup.sql), and run it.
3. In **Project Settings → API**, copy the **Project URL** and the **publishable key** (or the legacy `anon` public key).
4. In `script.js`, replace the two empty values at the top:

   ```js
   const SUPABASE_URL = "https://your-project.supabase.co";
   const SUPABASE_PUBLISHABLE_KEY = "your-publishable-or-anon-key";
   ```

   These two values are intended to be used in a public website. **Never use or publish a `service_role` or secret key.**
5. In Supabase **Authentication → URL Configuration**, set the site URL to:

   `https://yuzhubi0409.github.io/Yuzhu-Bi-2027-Becoming/`

   Add that same URL under allowed redirect URLs so email confirmation links return to the site.
6. Wait for GitHub Pages to redeploy, then open the site and create an account. If email confirmation is enabled, confirm the email before signing in. Use the same account on your other devices.

The heatmaps show the total hours for each activity on each day in 2027. Enter hours in 15-minute increments; saving a date replaces that activity's daily total, and entering `0` clears it. Color levels are under 0.5, 0.5–under 1, 1–under 2, and 2 or more hours.

The reading library and monthly money tracker are saved separately in the current browser. Book page counts, uploaded cover images, monthly income/spending, and emergency-fund estimates do not sync through Supabase.
