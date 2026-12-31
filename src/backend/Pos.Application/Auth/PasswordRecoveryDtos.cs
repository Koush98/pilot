namespace Pos.Application.Auth;

public sealed record ForgotPasswordRequest(string Email);
public sealed record ResetPasswordByEmailRequest(string Token, string Password);
public sealed record PasswordRecoveryMessage(string Message);
