# LuxuryStay backend

## Setup

1. Update `.env`, especially `JWT_SECRET_KEY` and (for the first setup) `ADMIN_PASSWORD`.
2. Start MongoDB and run `npm run seed:admin` once.
3. Run `npm run dev` during development, or `npm start` for a normal server process.

## Security

- Passwords use Argon2id; bcrypt is not used.
- `POST /api/auth/register` is intentionally limited to guest accounts.
- Send `Authorization: Bearer <token>` to protected routes after `POST /api/auth/login`.
- Staff, guest records, reservations, billing, reports, settings, and operational modules use role checks. Public room and about endpoints remain available for guest-facing pages.
- `POST /api/auth/logout` tells the client to discard its bearer token. JWTs are stateless, so no server session is stored.

## Images

Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` in `.env`. Send `multipart/form-data`: use `images` (up to 8 files) for room create/update; use `profileImage` for staff and guest create/update; and use `heroImage` for the About create/update endpoints. Only JPG, JPEG, PNG, and WebP images up to 5 MB are accepted. Responses store `{ url, publicId }` assets in MongoDB.

## Realtime and email

Connect Socket.IO with `auth: { token }` to receive the `notification` and `reservation:created` events. SMTP is optional for local development. Configure the `SMTP_*` values in `.env` to send booking confirmations and invoice PDFs.

## Booking workflow

- Find rooms available for a stay with `GET /api/reservation/available?checkInDate=2026-10-10&checkOutDate=2026-10-12&numberOfGuests=2`.
- Create a confirmed reservation with `POST /api/reservation/addReservation`.
- Check in only with the matching confirmed reservation. Include an optional `keyReference` to record the issued room key/card. Check-in marks the room occupied and reservation `checked-in`.
- Check-out records key return, marks the reservation `checked-out`, moves the room to cleaning, creates the invoice, and alerts housekeeping users.
- Guest accounts can access only their own reservations, service requests, feedback, and notifications. Managers and administrators can access operational records.
