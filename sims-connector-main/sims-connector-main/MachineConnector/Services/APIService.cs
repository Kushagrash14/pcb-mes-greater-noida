using System.Diagnostics;
using System.Net.Http.Json;
using MachineConnector.Models;

namespace MachineConnector.Services;


public static class ApiService
{
    private static readonly SocketsHttpHandler handler = new()
    {
        PooledConnectionLifetime = TimeSpan.FromMinutes(10),
        PooledConnectionIdleTimeout = TimeSpan.FromMinutes(10),
        MaxConnectionsPerServer = 10
    };
    private static readonly HttpClient client = new HttpClient(handler);

   public static async Task<bool> SendMachineResult(MachineResult result, string? idempotencyKey = null)
    {
        try
        {
            // Add connector information
            result.MachineCode = ConfigService.Settings.Machine.MachineCode;
            result.MachineName = ConfigService.Settings.Machine.Name;
            result.StationCode = ConfigService.Settings.Machine.StationCode;
            result.LineCode = ConfigService.Settings.Machine.LineCode;

            using var request = new HttpRequestMessage(
                HttpMethod.Post,
                ConfigService.Settings.Api.Url)
            {
                Content = JsonContent.Create(result),
            };

            if (!string.IsNullOrWhiteSpace(idempotencyKey))
            {
                request.Headers.TryAddWithoutValidation("Idempotency-Key", idempotencyKey);
            }

            using var response = await client.SendAsync(request);

            if (response.IsSuccessStatusCode)
            {
                if (Environment.UserInteractive)
                {
                    Console.WriteLine("✅ Sent Successfully");
                };
                return true;
            }

             if (Environment.UserInteractive)
                {
                    
                    Console.WriteLine($"❌ Server Error : {response.StatusCode}");
                };
            return false;
        }
        catch (Exception ex)
        {
            Console.WriteLine(ex.Message);
            return false;
        }
    }

}
