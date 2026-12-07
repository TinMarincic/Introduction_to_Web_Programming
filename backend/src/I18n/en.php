<?php

/*
 * English texts of the customers' emails (src/Mail/Emails.php), by the Bosnian
 * text as written there (the same idea as tools/pages/i18n/en.json for the
 * site). "{name}" is a parameter and must stay. tests/php/I18nTest.php fails
 * when a text in Emails.php has no entry here or an entry is not used.
 * Plain, polite British English with the same content as the Bosnian, in the
 * site's words: booking (not reservation), sign in, lesson, instructor,
 * student, ski school; the price list's lesson names come from content.en.json.
 */

declare(strict_types=1);

return [
    // Every customer email
    'Poštovani/Poštovana {name},' => 'Dear {name},',

    // Verification
    'Potvrdite vašu email adresu' => 'Verify your email address',
    'Molimo vas da kliknete na link kako biste potvrdili svoju email adresu:' => 'Please click the link below to verify your email address:',
    'Link vrijedi 48 sati.' => 'The link is valid for 48 hours.',

    // Password reset
    'Resetovanje lozinke - Unisport' => 'Password reset - Unisport',
    'Kliknite na link da postavite novu lozinku:' => 'Please click the link below to set a new password:',
    'Link ističe za 1 sat i može se iskoristiti samo jednom. Ako niste tražili promjenu lozinke, zanemarite ovaj email.'
        => 'The link expires in 1 hour and can only be used once. If you did not ask to change your password, please ignore this email.',

    // Registration with an address that already has an account
    'Već imate račun' => 'You already have an account',
    'Neko je pokušao napraviti novi račun s ovom email adresom, ali vi već imate račun kod nas.'
        => 'Someone tried to create a new account with this email address, but you already have an account with us.',
    'Prijavite se postojećom lozinkom. Ako ste je zaboravili, postavite novu ovdje:'
        => 'Please sign in with your existing password. If you have forgotten it, you can set a new one here:',
    'Ako to niste bili vi, zanemarite ovaj email.' => 'If this was not you, please ignore this email.',

    // Private lesson confirmed
    'Rezervacija potvrđena' => 'Booking confirmed',
    'Vaša rezervacija je potvrđena:' => 'Your booking is confirmed:',
    'Datum' => 'Date',
    'Vrijeme' => 'Time',
    'Instruktor' => 'Instructor',
    'Usluga' => 'Lesson',
    'Cijena' => 'Price',
    'Ako ne možete doći, otkažite rezervaciju na stranici (Moje rezervacije).'
        => 'If you cannot come, please cancel the booking on the website (Your bookings).',

    // Ski-school sign-up received (the site calls it a ski school booking)
    'Prijava za ski školu' => 'Ski school booking',
    'Prijava za ski školu je zaprimljena:' => 'We have received your ski school booking:',
    'Polaznik' => 'Student',
    'Sedmica' => 'Week',
    'Nivo' => 'Level',
    'početnik' => 'Beginner',
    'napredni' => 'Advanced',

    // Cancelled by the admin
    'Vaša rezervacija je otkazana' => 'Your booking was cancelled',
    'Izvinjavamo se, ali vaša rezervacija za termin {when} je otkazana.' => 'We are sorry, but your booking for {when} has been cancelled.',
    'Ukoliko želite, možete napraviti novu rezervaciju putem naše stranice.' => 'If you wish, you can make a new booking on our website.',
    'Ski škola, {week}' => 'Ski school, {week}',

    // The admin closed the day (range cancellation)
    'Škola ne radi – rezervacija otkazana' => 'Ski school closed – booking cancelled',
    'Nažalost, škola skijanja ne radi na dan {date}, pa je vaša rezervacija za termin {when} (instruktor: {instructor}) otkazana.'
        => 'Unfortunately the ski school is closed on {date}, so your booking for {when} (instructor: {instructor}) has been cancelled.',
    'Nažalost, škola skijanja ne radi na dan {date}, pa je vaša rezervacija za termin {when} otkazana.'
        => 'Unfortunately the ski school is closed on {date}, so your booking for {when} has been cancelled.',
    'Izvinjavamo se zbog neugodnosti. Novi termin možete rezervisati ovdje:' => 'We apologise for the inconvenience. You can book a new lesson here:',
];
