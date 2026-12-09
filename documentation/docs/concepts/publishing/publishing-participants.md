---
title: Participants
---

Participant publishing controls visibility of the participant list.

## Why Participant Publishing?

- **Entry Management**: Accept entries internally before announcing participant list
- **Privacy**: Control when participant information becomes public
- **Marketing**: Coordinate announcements with promotional campaigns
- **Staged Entries**: Announce wildcards separately from direct acceptances

## Publishing Participants

```ts
engine.publishParticipants();

// Clear previous publications and republish
engine.publishParticipants({
  removePriorValues: true,
});

// Publish with embargo — recorded and reported by getPublishState; no factory query withholds the list by it,
// so the client serving the list holds it back until the embargo passes
engine.publishParticipants({
  embargo: '2024-06-10T09:00:00Z',
});
```

See [Embargo and Scheduled Rounds](./publishing-embargo.md) for details on how embargo enforcement works across all publishing levels.

**API Reference:** [publishParticipants](/docs/governors/publishing-governor#publishparticipants)

## Unpublishing Participants

```ts
engine.unPublishParticipants({
  removePriorValues: true,
});
```

**API Reference:** [unPublishParticipants](/docs/governors/publishing-governor#unpublishparticipants)

## Privacy Policies

Publishing integrates with **privacy policies** to control which participant attributes are visible. A privacy
template is an **allow-list**: an attribute is kept only when the template sets it to `true`, so a template that only
names attributes as `false` keeps nothing. `'*': true` keeps every attribute the template does not set to `false` (see
[Privacy and Data Protection](../participants.md#privacy-and-data-protection)):

### Participant Privacy Policy

```ts
import { policyConstants } from 'competition-factory';

const privacyPolicy = {
  participant: {
    '*': true, // keep every attribute not set to false
    contacts: false, // Hide contact information
    person: { '*': true, addresses: false, contacts: false }, // Hide addresses
    individualParticipants: {
      // For pairs/teams
      '*': true,
      contacts: false,
      person: { '*': true, addresses: false, contacts: false },
    },
  },
};

// Apply privacy policy during publishing
const { eventData } = engine.publishEvent({
  eventId,
  returnEventData: true,
  policyDefinitions: { [policyConstants.POLICY_TYPE_PARTICIPANT]: privacyPolicy },
});

// Participant data in eventData respects privacy policy
// Internal operations still have access to complete data
```

**API Reference:** [publishEvent](/docs/governors/publishing-governor#publishevent)

### Display Settings

Control visibility of specific schedule attributes. Display settings are keyed by draw (`default` for every draw
without its own entry); each draw's `scheduleDetails` lists the schedule attributes to show (`true`) or remove
(`false`), for the `dates` given (an empty `dates` applies to any date):

```ts
const displaySettings = {
  draws: {
    default: {
      scheduleDetails: [
        {
          attributes: {
            scheduledTime: false, // Hide specific times
            courtOrder: false,
          },
          dates: [],
        },
      ],
    },
  },
};

engine.setEventDisplay({
  eventId,
  displaySettings,
});

// scheduleDetails are applied to matchUp schedules when usePublishState: true in queries
```

A hidden `scheduledTime` stays hidden from the fields derived from it: the published `isoDateString` carries the date
only, and a time after recovery reckoned from the hidden time is withheld.

**API Reference:** [setEventDisplay](/docs/governors/publishing-governor#seteventdisplay)

### Privacy by Default

Apply privacy policies consistently:

```ts
const defaultPrivacyPolicy = {
  participant: {
    '*': true,
    contacts: false,
    person: { '*': true, addresses: false, contacts: false },
    individualParticipants: {
      '*': true,
      contacts: false,
      person: { '*': true, addresses: false, contacts: false },
    },
  },
};

// Attach to tournament for consistent application
engine.attachPolicies({
  policyDefinitions: {
    [policyConstants.POLICY_TYPE_PARTICIPANT]: defaultPrivacyPolicy,
  },
});
```

An attached privacy policy is applied to the event data that publishing builds. `getParticipants` applies only the
policy passed in its own `policyDefinitions`.
