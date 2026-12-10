using MachineConnector.Models;
using Microsoft.Extensions.Logging;
namespace MachineConnector.Services;

using Microsoft.Extensions.Hosting;

public class RetryService : BackgroundService
{
    private readonly FileQueueStore _queue;

    private readonly FileProcessor _processor;
    private readonly FctResultQueueStore _resultQueue;

    private readonly ILogger<RetryService> _logger;

    

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)    
    {

        if (!ConfigService.IsConfigured)
        {
            _logger.LogError("connector.json not found. Machine Connector is not configured.");
            return;
        }
        
        _logger.LogInformation(
        "Retry service started. Interval: {Interval} ms, Batch Size: {BatchSize}",
        ConfigService.Settings.Api.RetryIntervalMs,
        ConfigService.Settings.Api.BatchSize
        );

        using var timer = new PeriodicTimer(
            TimeSpan.FromMilliseconds(ConfigService.Settings.Api.RetryIntervalMs));

        try
        {
            while (await timer.WaitForNextTickAsync(stoppingToken))
            {
                await RetryPending();
            }
        }
        catch (OperationCanceledException)
        {
            _logger.LogInformation("Retry Service stopped.");
        }
    }

    private async Task RetryPending()
    {
        List<QueueItem> files = _queue.GetFailedFiles(
            ConfigService.Settings.Api.BatchSize,
            ConfigService.Settings.Api.MaxRetryCount
        );

        foreach (QueueItem item in files)
        {
            try
            {
                await _processor.Process(item.FilePath);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(
                    ex,
                    "Retry failed for file {File}.",
                    item.FilePath);
            }
        }

        List<FctResultQueueItem> results = _resultQueue.GetEligible(
            ConfigService.Settings.Api.BatchSize,
            ConfigService.Settings.Api.MaxRetryCount
        );

        foreach (var item in results)
        {
            if (!_resultQueue.TryClaim(item.Id, ConfigService.Settings.Api.MaxRetryCount))
            {
                continue;
            }

            try
            {
                if (await ApiService.SendMachineResult(item.Result, item.ResultKey))
                {
                    _resultQueue.MarkUploaded(item.ResultKey);
                }
                else
                {
                    _resultQueue.MarkFailed(item.ResultKey, "MES rejected or could not receive the FCT result.");
                }
            }
            catch (Exception ex)
            {
                _resultQueue.MarkFailed(item.ResultKey, ex.Message);
                _logger.LogWarning(ex, "FCT result upload retry failed for queue item {QueueId}.", item.Id);
            }
        }

        if (files.Count > 0 || results.Count > 0)
        {
            _logger.LogInformation(
                "Retry cycle completed. Checked {FileCount} file(s) and {ResultCount} FCT result(s).",
                files.Count,
                results.Count
            );
        }
    }

    public RetryService(
        FileProcessor processor,
        FileQueueStore queue,
        FctResultQueueStore resultQueue,
        ILogger<RetryService> logger)
    {
        _processor = processor;
        _queue = queue;
        _resultQueue = resultQueue;
        _logger = logger;
    }



}
