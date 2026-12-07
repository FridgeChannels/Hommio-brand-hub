'use strict';

// survey_question_presets.seed.json · Brand Hub survey question catalog
window.surveyQuestionPresetSeed = {
  "schema_version": 1,
  "catalog_key": "hommio_survey_question_presets",
  "locale": "en-US",
  "presets": [
    {
      "preset_key": "replenishment_cycle.default",
      "version": 1,
      "dimension_key": "replenishment_cycle",
      "dimension_name": "Replenishment Cycle",
      "question_type": "single_choice",
      "question_text": "How often do you typically restock this product?",
      "context_kind": "product_or_category",
      "context_question_text": {
        "product": "How often do you typically restock {{product_name}}?",
        "category": "How often do you typically restock products in the {{category_name}} category?"
      },
      "sort_order": 10,
      "status": "active",
      "search_keywords": ["restock", "replenishment", "refill", "repurchase", "frequency", "purchase cycle"],
      "options": [
        { "value_key": "LT_7D", "label": "Less than 7 days", "sort_order": 10 },
        { "value_key": "D7_13", "label": "Every 7–13 days", "sort_order": 20 },
        { "value_key": "D14_29", "label": "Every 14–29 days", "sort_order": 30 },
        { "value_key": "D30_59", "label": "Every 30–59 days", "sort_order": 40 },
        { "value_key": "D60_PLUS", "label": "Every 60 days or more", "sort_order": 50 },
        { "value_key": "IRREGULAR", "label": "I don't have a regular schedule", "sort_order": 60 },
        { "value_key": "UNKNOWN", "label": "I'm not sure", "sort_order": 70 }
      ]
    },
    {
      "preset_key": "subscription_interest.default",
      "version": 1,
      "dimension_key": "subscription_interest",
      "dimension_name": "Subscription Interest",
      "question_type": "single_choice",
      "question_text": "How interested would you be in receiving this product on a regular subscription?",
      "context_kind": "product_or_category",
      "context_question_text": {
        "product": "How interested would you be in receiving {{product_name}} on a regular subscription?",
        "category": "How interested would you be in a recurring subscription for products in the {{category_name}} category?"
      },
      "sort_order": 20,
      "status": "active",
      "search_keywords": ["subscription", "subscribe", "autoship", "recurring", "automatic delivery"],
      "options": [
        { "value_key": "HIGH", "label": "Very interested", "sort_order": 10 },
        { "value_key": "MEDIUM", "label": "Somewhat interested", "sort_order": 20 },
        { "value_key": "LOW", "label": "Slightly interested", "sort_order": 30 },
        { "value_key": "NONE", "label": "Not interested", "sort_order": 40 },
        { "value_key": "UNKNOWN", "label": "I'm not sure", "sort_order": 50 }
      ]
    },
    {
      "preset_key": "price_preference.default",
      "version": 1,
      "dimension_key": "price_preference",
      "dimension_name": "Price Preference",
      "question_type": "single_choice",
      "question_text": "Which price tier do you usually prefer when shopping for products like this?",
      "context_kind": "product_or_category",
      "context_question_text": {
        "product": "Which price tier do you usually prefer when shopping for products like {{product_name}}?",
        "category": "Which price tier do you usually prefer when shopping for products in the {{category_name}} category?"
      },
      "sort_order": 30,
      "status": "active",
      "search_keywords": ["price", "budget", "premium", "mid-range", "affordability", "price preference"],
      "options": [
        { "value_key": "BUDGET", "label": "Budget-friendly options", "sort_order": 10 },
        { "value_key": "MID_RANGE", "label": "Mid-range options", "sort_order": 20 },
        { "value_key": "PREMIUM", "label": "Premium options", "sort_order": 30 },
        { "value_key": "NO_PREFERENCE", "label": "No particular price preference", "sort_order": 40 },
        { "value_key": "UNKNOWN", "label": "I'm not sure", "sort_order": 50 }
      ]
    },
    {
      "preset_key": "price_sensitivity.default",
      "version": 1,
      "dimension_key": "price_sensitivity",
      "dimension_name": "Price Sensitivity",
      "question_type": "single_choice",
      "question_text": "If the price of this product increased by 10%, how likely would you be to switch to a lower-priced alternative?",
      "context_kind": "product_or_category",
      "context_question_text": {
        "product": "If the price of {{product_name}} increased by 10%, how likely would you be to switch to a lower-priced alternative?",
        "category": "If the price of a product you regularly buy in the {{category_name}} category increased by 10%, how likely would you be to switch to a lower-priced alternative?"
      },
      "sort_order": 40,
      "status": "active",
      "search_keywords": ["price", "sensitivity", "discount", "price increase", "cheaper", "switch", "10%"],
      "options": [
        { "value_key": "VERY_HIGH", "label": "Very likely", "sort_order": 10 },
        { "value_key": "HIGH", "label": "Somewhat likely", "sort_order": 20 },
        { "value_key": "MEDIUM", "label": "Neither likely nor unlikely", "sort_order": 30 },
        { "value_key": "LOW", "label": "Somewhat unlikely", "sort_order": 40 },
        { "value_key": "VERY_LOW", "label": "Very unlikely", "sort_order": 50 },
        { "value_key": "UNKNOWN", "label": "I'm not sure", "sort_order": 60 }
      ]
    },
    {
      "preset_key": "household_size.default",
      "version": 1,
      "dimension_key": "household_size",
      "dimension_name": "Household Size",
      "question_type": "single_choice",
      "question_text": "How many people, including yourself, live in your household?",
      "context_kind": "none",
      "context_question_text": {},
      "sort_order": 50,
      "status": "active",
      "search_keywords": ["household", "family", "people", "size", "family size"],
      "options": [
        { "value_key": "ONE", "label": "1 person", "sort_order": 10 },
        { "value_key": "TWO", "label": "2 people", "sort_order": 20 },
        { "value_key": "THREE_TO_FOUR", "label": "3–4 people", "sort_order": 30 },
        { "value_key": "FIVE_PLUS", "label": "5 or more people", "sort_order": 40 },
        { "value_key": "UNKNOWN", "label": "Prefer not to say", "sort_order": 50 }
      ]
    },
    {
      "preset_key": "recipe_interest.default",
      "version": 1,
      "dimension_key": "recipe_interest",
      "dimension_name": "Recipe Interest",
      "question_type": "single_choice",
      "question_text": "How interested are you in discovering new recipes featuring this product?",
      "context_kind": "product_or_category",
      "context_question_text": {
        "product": "How interested are you in discovering new recipes featuring {{product_name}}?",
        "category": "How interested are you in discovering new recipes featuring products in the {{category_name}} category?"
      },
      "sort_order": 60,
      "status": "active",
      "search_keywords": ["recipe", "cooking", "meal", "food", "preparation ideas"],
      "options": [
        { "value_key": "HIGH", "label": "Very interested", "sort_order": 10 },
        { "value_key": "MEDIUM", "label": "Somewhat interested", "sort_order": 20 },
        { "value_key": "LOW", "label": "Slightly interested", "sort_order": 30 },
        { "value_key": "NONE", "label": "Not interested", "sort_order": 40 },
        { "value_key": "UNKNOWN", "label": "I'm not sure", "sort_order": 50 }
      ]
    }
  ]
};
