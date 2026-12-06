<?php

declare(strict_types=1);

namespace UniSport\Routes;

use Flight;
use UniSport\Http\Input;
use UniSport\Http\Response;
use UniSport\Service\AuthService;

final class AuthRoutes
{
    public static function register(): void
    {
        Flight::route('POST /auth/register', static function (): void {
            (new AuthService())->register(Input::json());
            Response::json(['message' => 'Registracija uspješna! Provjerite email i potvrdite svoju adresu.'], 201);
        });

        Flight::route('POST /auth/login', static function (): void {
            $result = (new AuthService())->login(Input::json());
            Response::noStore();
            Response::json($result);
        });

        Flight::route('POST /auth/verify-email', static function (): void {
            (new AuthService())->verifyEmail(Input::json());
            Response::json(['message' => 'Email adresa je potvrđena. Sada se možete prijaviti.']);
        });

        Flight::route('POST /auth/resend-verification', static function (): void {
            Response::json(['message' => (new AuthService())->resendVerification(Input::json())]);
        });

        Flight::route('POST /auth/forgot-password', static function (): void {
            Response::json(['message' => (new AuthService())->forgotPassword(Input::json())]);
        });

        Flight::route('POST /auth/reset-password', static function (): void {
            (new AuthService())->resetPassword(Input::json());
            Response::json(['message' => 'Lozinka je promijenjena. Prijavite se novom lozinkom.']);
        });
    }
}
