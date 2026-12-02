https://datazip.atlassian.net/wiki/x/AQBcN

So we have done an extensive research and created this doc (note it's still in POC). 

Now we are gonna split it into small parts and develop one by one. The above doc is just for reference. What we are gonna work on now can be much more simpler.

---

## Goal
We have found from telemetry data that our clients are facing a difficulty in configuring destination config, and therefore dropping of from using OLake. It affects our adoption. 

We need a way to identify what errors are actually occuring, so that we can know and understand is the error. We already have telemetry in place but we are thinking to have a report button in the UI. 

## Report Button

You know in mac sometimes we get send report dialog when something fails. 
![alt text](image.png)

We need to have a similar report button in the error dialog when destination test connection fails where we tell the user no sensitive info is shared. 

and we send the configured config, error message, olake version, destination type, and other info that can be useful for helping us find out what is difficult for the user. These report are sent to a channel to OLake Slack (no need for user's auth) just send to OLake #report channel (that will be private for OLake maintainers only)

--- 

This is the idea, very simple and we will brainstorm how we can do that and what all info can be included in the report. 



