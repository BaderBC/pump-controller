#pragma once

void networkSetup();         // Wi-Fi station mode; call before starting the web server
void networkTask(void *);    // keeps Wi-Fi up and reports status to the backend
