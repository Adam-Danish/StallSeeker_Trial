# StallSeeker

**Find nearby food stalls, check their location, and see what’s available before you visit.**

Food stalls and trucks can be hard to find when their locations, opening hours, and menus change. Customers may travel to a stall only to discover it is closed or the dish they wanted is unavailable. StallSeeker helps customers check vendor-shared details before setting out, while giving vendors a place to update their stall information and availability.

## Try StallSeeker

**[stallseeker.my](https://stallseeker.my)**

StallSeeker is an Android-first project built with Flutter, with a browser version visitors can try. Browse stalls as a guest. Sign in to follow stalls or dishes, receive updates, and request self-collect bookings.

## Screenshots

<table>
  <tr>
    <td align="center"><strong>Find nearby stalls</strong><br><img src="docs/images/stallseeker-customer-map.PNG" width="220" alt="StallSeeker customer map"></td>
    <td align="center"><strong>Check menu and stock</strong><br><img src="docs/images/stallseeker-menu-stock-status.PNG" width="220" alt="StallSeeker menu and stock status"></td>
    <td align="center"><strong>Manage a stall</strong><br><img src="docs/images/stallseeker-vendor-dashboard.jpg" width="220" alt="StallSeeker vendor dashboard"></td>
  </tr>
  <tr>
    <td align="center"><strong>Get stock notifications</strong><br><img src="docs/images/stallseeker-stock-notifications.PNG" width="220" alt="StallSeeker stock notifications"></td>
    <td align="center"><strong>Follow stalls</strong><br><img src="docs/images/stallseeker-followed-stalls.PNG" width="220" alt="StallSeeker followed stalls"></td>
    <td align="center"><strong>Choose items for self-collect</strong><br><img src="docs/images/stallseeker-self-collect-order.jpg" width="220" alt="Customer choosing menu items for a self-collect order"></td>
  </tr>
</table>

## Who uses StallSeeker

| User | What they can do |
|---|---|
| **Customer** | Find stalls on a map or in a list, check menus and availability, view directions, follow stalls or dishes, and request self-collect bookings. |
| **Vendor** | Share a live stall location, update stall details and opening hours, manage menu items and stock, and review booking requests. |

## Project facts

| Area | Details |
|---|---|
| App | Android-first project built with Flutter and Dart |
| Browser demo | Available at [stallseeker.my](https://stallseeker.my) |
| Backend | Firebase Authentication, Firestore, Cloud Storage, Cloud Functions, and Cloud Messaging |
| Maps and location | Google Maps and device location services |
| Payments | Stripe card payments for self-collect bookings |

## Current limitations

- Stall locations, opening hours, menus, and item availability depend on vendors keeping their information up to date.
- Map and location features need location permission and available device or browser location services.
- Some features may behave differently in the browser demo than in the Android app, depending on browser support and permissions.

## About

StallSeeker is an Android-first Flutter project for helping customers discover nearby food vendors and helping vendors share what they offer. The browser demo lets visitors explore the customer experience at [stallseeker.my](https://stallseeker.my).

## License

See [LICENSE](LICENSE) for the terms covering the source code, documentation, screenshots, and other project materials in this repository.
