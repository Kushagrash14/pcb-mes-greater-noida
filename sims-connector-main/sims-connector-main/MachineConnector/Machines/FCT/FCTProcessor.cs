using MachineConnector.Models;
using MachineConnector.Services;

namespace MachineConnector.Machines.FCT;

public class FCTProcessor
{
    private readonly FCTTailReader _reader = new();
    private readonly FCTParser _parser = new();
    private readonly FctResultQueueStore _resultQueue;

    private const int RetryIntervalMs = 500;
    private const int InactivityTimeoutMs = 5000;
    private const int MaxProcessingTimeMs = 30000;

    public FCTProcessor(FctResultQueueStore resultQueue)
    {
        _resultQueue = resultQueue;
    }

    public void Initialize(string filePath, long offset, string buffer)
    {
        _reader.Initialize(filePath, offset, buffer);
    }

    public (long Offset, string Buffer)? GetCursor(string filePath)
    {
        return _resultQueue.GetCursor(filePath);
    }

    public void PersistCursor(string filePath)
    {
        var cursor = _reader.GetCursor(filePath);
        _resultQueue.PersistBatch(filePath, cursor.Offset, cursor.Buffer, Array.Empty<MachineResult>());
    }

    public bool IsInitialized(string filePath)
    {
        return _reader.IsInitialized(filePath);
    }

    public async Task Process(string filePath)
    {
        DateTime startedAt = DateTime.UtcNow;
        DateTime lastActivityAt = DateTime.UtcNow;

        long lastFileSize = -1;

        while (true)
        {
            if (!File.Exists(filePath))
            {
                Console.WriteLine($"File no longer exists: {filePath}");
                return;
            }

            // ---------------------------------------------
            // Check hard timeout
            // ---------------------------------------------
            if ((DateTime.UtcNow - startedAt).TotalMilliseconds
                >= MaxProcessingTimeMs)
            {
                Console.WriteLine(
                    $"Processing timeout after {MaxProcessingTimeMs} ms: {filePath}"
                );

                return;
            }

            try
            {
                long currentFileSize = new FileInfo(filePath).Length;

                // File is still growing
                if (currentFileSize != lastFileSize)
                {
                    lastFileSize = currentFileSize;
                    lastActivityAt = DateTime.UtcNow;
                }

                // ---------------------------------------------
                // Read ONLY new bytes
                // ---------------------------------------------
                List<string> records = _reader.Read(filePath);

                var results = new List<MachineResult>();

                foreach (string record in records)
                {
                    MachineResult? result = _parser.Parse(record);

                    if (result == null)
                    {
                        continue;
                    }

                    result.MachineName = ConfigService.Settings.Machine.Name;
                    result.MachineCode = ConfigService.Settings.Machine.MachineCode;
                    result.StationCode = ConfigService.Settings.Machine.StationCode;
                    result.LineCode = ConfigService.Settings.Machine.LineCode;
                    results.Add(result);
                }

                var cursor = _reader.GetCursor(filePath);
                if (_reader.CursorDirty || results.Count > 0)
                {
                    _resultQueue.PersistBatch(filePath, cursor.Offset, cursor.Buffer, results);
                }

                foreach (var result in results)
                {
                    var resultKey = FctResultQueueStore.GetResultKey(result);
                    if (!_resultQueue.TryClaim(result, ConfigService.Settings.Api.MaxRetryCount))
                    {
                        continue;
                    }

                    try
                    {
                        if (await ApiService.SendMachineResult(result, resultKey))
                        {
                            _resultQueue.MarkUploaded(resultKey);
                        }
                        else
                        {
                            _resultQueue.MarkFailed(resultKey, "MES rejected or could not receive the FCT result.");
                        }
                    }
                    catch (Exception ex)
                    {
                        _resultQueue.MarkFailed(resultKey, ex.Message);
                    }
                }

                // ---------------------------------------------
                // Result is durable in SQLite before any upload attempt.
                // ---------------------------------------------
                if (results.Count > 0)
                {
                    return;
                }

                // ---------------------------------------------
                // File stopped changing
                // No valid result found
                // ---------------------------------------------
                if ((DateTime.UtcNow - lastActivityAt)
                    .TotalMilliseconds >= InactivityTimeoutMs)
                {
                    Console.WriteLine(
                        $"File inactive for {InactivityTimeoutMs} ms. Stopping: {filePath}"
                    );

                    return;
                }
            }
            catch (IOException)
            {
                // Machine may still have the file open.
                // Don't fail immediately.
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Error while processing {filePath}: {ex.Message}");
            }

            await Task.Delay(RetryIntervalMs);
        }
    }
}
