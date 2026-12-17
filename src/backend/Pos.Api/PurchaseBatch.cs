using Microsoft.EntityFrameworkCore;
using Pos.Application.Common;
using Pos.Application.Inventory;

namespace Pos.Api;

public sealed record PurchaseBatchItemResult(Guid ClientGeneratedId, string Status, PurchaseReceiptResponse? Receipt, string? Message, IReadOnlyDictionary<string, string[]>? Errors);

public static class PurchaseBatch
{
    public static async Task<PurchaseBatchItemResult[]> ExecuteAsync(PurchaseReceiptRequest[]? requests, IServiceScopeFactory scopes, CancellationToken ct)
    {
        if (requests is null || requests.Length is < 1 or > 50 || requests.Any(r => r is null || r.ClientGeneratedId == Guid.Empty) || requests.Select(r => r.ClientGeneratedId).Distinct().Count() != requests.Length)
            throw new AppValidationException(new Dictionary<string, string[]> { ["purchases"] = ["Supply 1–50 purchases with distinct, non-empty command UUIDs."] });
        var results = new List<PurchaseBatchItemResult>();
        foreach (var request in requests)
        {
            // A fresh unit of work prevents a failed item from leaking tracked changes into the next.
            await using var scope = scopes.CreateAsyncScope();
            var service = scope.ServiceProvider.GetRequiredService<PurchaseReceiptService>();
            try
            {
                var receipt = await service.RecordAsync(request, ct);
                results.Add(new(request.ClientGeneratedId, receipt.IdempotentReplay ? "replayed" : "created", receipt, null, null));
            }
            catch (AppValidationException ex) { results.Add(new(request.ClientGeneratedId, "invalid", null, ex.Message, ex.Errors)); }
            catch (NotFoundException ex) { results.Add(new(request.ClientGeneratedId, "not_found", null, ex.Message, null)); }
            catch (ForbiddenException) { results.Add(new(request.ClientGeneratedId, "forbidden", null, "The requested operation is not allowed.", null)); }
            catch (ConflictException ex) { results.Add(new(request.ClientGeneratedId, "conflict", null, ex.Message, null)); }
            catch (DbUpdateConcurrencyException) { results.Add(new(request.ClientGeneratedId, "conflict", null, "Record changed. Retry the original command.", null)); }
        }
        return results.ToArray();
    }
}
