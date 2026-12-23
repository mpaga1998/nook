// Generated with `supabase gen types typescript` (public schema) on
// 2026-12-04; the local stack built from supabase/migrations and the live
// project gave the same tables, views and functions. Only the helper generics
// at the bottom are trimmed. Regenerate after every schema change:
//   npx supabase start && npx supabase gen types typescript --local --schema public
// then keep the layout of this file.

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
  public: {
    Tables: {
      follows: {
        Row: {
          created_at: string
          followee_id: string
          follower_id: string
          id: string
        }
        Insert: {
          created_at?: string
          followee_id: string
          follower_id: string
          id?: string
        }
        Update: {
          created_at?: string
          followee_id?: string
          follower_id?: string
          id?: string
        }
        Relationships: []
      }
      geocode_cache: {
        Row: {
          created_at: string | null
          lat: number
          lng: number
          place_key: string
        }
        Insert: {
          created_at?: string | null
          lat: number
          lng: number
          place_key: string
        }
        Update: {
          created_at?: string | null
          lat?: number
          lng?: number
          place_key?: string
        }
        Relationships: []
      }
      itineraries: {
        Row: {
          arrival_location: string | null
          budget: string | null
          created_at: string | null
          departure_location: string | null
          end_date: string | null
          id: string
          interests: string[] | null
          is_public: boolean
          markdown_content: string
          start_date: string | null
          title: string
          travel_pace: string | null
          trip_plan: Json | null
          trip_type: string | null
          updated_at: string | null
          user_id: string
        }
        Insert: {
          arrival_location?: string | null
          budget?: string | null
          created_at?: string | null
          departure_location?: string | null
          end_date?: string | null
          id?: string
          interests?: string[] | null
          is_public?: boolean
          markdown_content: string
          start_date?: string | null
          title: string
          travel_pace?: string | null
          trip_plan?: Json | null
          trip_type?: string | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          arrival_location?: string | null
          budget?: string | null
          created_at?: string | null
          departure_location?: string | null
          end_date?: string | null
          id?: string
          interests?: string[] | null
          is_public?: boolean
          markdown_content?: string
          start_date?: string | null
          title?: string
          travel_pace?: string | null
          trip_plan?: Json | null
          trip_type?: string | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "itineraries_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      itinerary_cache: {
        Row: {
          created_at: string | null
          markdown: string
          trip_key: string
          trip_plan: Json | null
          user_id: string
        }
        Insert: {
          created_at?: string | null
          markdown: string
          trip_key: string
          trip_plan?: Json | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          markdown?: string
          trip_key?: string
          trip_plan?: Json | null
          user_id?: string
        }
        Relationships: []
      }
      itinerary_places: {
        Row: {
          context: string | null
          created_at: string | null
          day: number
          id: string
          itinerary_id: string
          lat: number
          lng: number
          name: string
          type: string
        }
        Insert: {
          context?: string | null
          created_at?: string | null
          day: number
          id?: string
          itinerary_id: string
          lat: number
          lng: number
          name: string
          type: string
        }
        Update: {
          context?: string | null
          created_at?: string | null
          day?: number
          id?: string
          itinerary_id?: string
          lat?: number
          lng?: number
          name?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "itinerary_places_itinerary_id_fkey"
            columns: ["itinerary_id"]
            isOneToOne: false
            referencedRelation: "itineraries"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          actor_id: string
          created_at: string
          id: string
          kind: string
          pin_id: string | null
          read_at: string | null
          recipient_id: string
        }
        Insert: {
          actor_id: string
          created_at?: string
          id?: string
          kind: string
          pin_id?: string | null
          read_at?: string | null
          recipient_id: string
        }
        Update: {
          actor_id?: string
          created_at?: string
          id?: string
          kind?: string
          pin_id?: string | null
          read_at?: string | null
          recipient_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_pin_id_fkey"
            columns: ["pin_id"]
            isOneToOne: false
            referencedRelation: "pins"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_settings: {
        Row: {
          push_bookmark: boolean
          push_comment: boolean
          push_follow: boolean
          push_like: boolean
          updated_at: string
          user_id: string
        }
        Insert: {
          push_bookmark?: boolean
          push_comment?: boolean
          push_follow?: boolean
          push_like?: boolean
          updated_at?: string
          user_id?: string
        }
        Update: {
          push_bookmark?: boolean
          push_comment?: boolean
          push_follow?: boolean
          push_like?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          user_agent: string | null
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      pin_bookmarks: {
        Row: {
          created_at: string | null
          id: string
          pin_id: string
          user_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          pin_id: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          pin_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pin_bookmarks_pin_id_fkey"
            columns: ["pin_id"]
            isOneToOne: false
            referencedRelation: "pins"
            referencedColumns: ["id"]
          },
        ]
      }
      pin_comments: {
        Row: {
          body: string
          created_at: string
          id: string
          pin_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          body: string
          created_at?: string
          id?: string
          pin_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          pin_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pin_comments_pin_id_fkey"
            columns: ["pin_id"]
            isOneToOne: false
            referencedRelation: "pins"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pin_comments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      pin_likes: {
        Row: {
          created_at: string
          pin_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          pin_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          pin_id?: string
          user_id?: string
        }
        Relationships: []
      }
      pin_reactions: {
        Row: {
          created_at: string
          kind: string
          pin_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          kind: string
          pin_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          kind?: string
          pin_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pin_reactions_pin_id_fkey"
            columns: ["pin_id"]
            isOneToOne: false
            referencedRelation: "pins"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pin_reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      pin_reports: {
        Row: {
          created_at: string
          id: string
          pin_id: string
          reason: string
          reporter_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          pin_id: string
          reason: string
          reporter_id: string
        }
        Update: {
          created_at?: string
          id?: string
          pin_id?: string
          reason?: string
          reporter_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pin_reports_pin_id_fkey"
            columns: ["pin_id"]
            isOneToOne: false
            referencedRelation: "pins"
            referencedColumns: ["id"]
          },
        ]
      }
      pins: {
        Row: {
          address: string | null
          best_time: string | null
          bookmark_count: number | null
          category: string
          comment_count: number
          created_at: string
          created_by: string
          description: string | null
          id: string
          image_urls: string[]
          is_hidden: boolean
          lat: number
          lng: number
          photo_credit: string | null
          report_count: number
          source_author: string | null
          source_platform: string | null
          source_url: string | null
          tip: string[] | null
          tips: string[]
          title: string
        }
        Insert: {
          address?: string | null
          best_time?: string | null
          bookmark_count?: number | null
          category: string
          comment_count?: number
          created_at?: string
          created_by: string
          description?: string | null
          id?: string
          image_urls?: string[]
          is_hidden?: boolean
          lat: number
          lng: number
          photo_credit?: string | null
          report_count?: number
          source_author?: string | null
          source_platform?: string | null
          source_url?: string | null
          tip?: string[] | null
          tips?: string[]
          title: string
        }
        Update: {
          address?: string | null
          best_time?: string | null
          bookmark_count?: number | null
          category?: string
          comment_count?: number
          created_at?: string
          created_by?: string
          description?: string | null
          id?: string
          image_urls?: string[]
          is_hidden?: boolean
          lat?: number
          lng?: number
          photo_credit?: string | null
          report_count?: number
          source_author?: string | null
          source_platform?: string | null
          source_url?: string | null
          tip?: string[] | null
          tips?: string[]
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "pins_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          adult_confirmed_at: string | null
          age: number | null
          avatar_url: string | null
          bio: string | null
          country_code: string | null
          created_at: string
          dob: string | null
          first_name: string | null
          followers_count: number
          following_count: number
          handle: string | null
          hostel_name: string | null
          hostel_verified_at: string | null
          id: string
          is_admin: boolean
          last_name: string | null
          role: string
          terms_accepted_at: string | null
          username: string
        }
        Insert: {
          adult_confirmed_at?: string | null
          age?: number | null
          avatar_url?: string | null
          bio?: string | null
          country_code?: string | null
          created_at?: string
          dob?: string | null
          first_name?: string | null
          followers_count?: number
          following_count?: number
          handle?: string | null
          hostel_name?: string | null
          hostel_verified_at?: string | null
          id: string
          is_admin?: boolean
          last_name?: string | null
          role?: string
          terms_accepted_at?: string | null
          username: string
        }
        Update: {
          adult_confirmed_at?: string | null
          age?: number | null
          avatar_url?: string | null
          bio?: string | null
          country_code?: string | null
          created_at?: string
          dob?: string | null
          first_name?: string | null
          followers_count?: number
          following_count?: number
          handle?: string | null
          hostel_name?: string | null
          hostel_verified_at?: string | null
          id?: string
          is_admin?: boolean
          last_name?: string | null
          role?: string
          terms_accepted_at?: string | null
          username?: string
        }
        Relationships: []
      }
      planner_members: {
        Row: { created_at: string; until: string | null; user_id: string }
        Insert: { created_at?: string; until?: string | null; user_id: string }
        Update: { created_at?: string; until?: string | null; user_id?: string }
        Relationships: []
      }
      planner_trips: {
        Row: { created_at: string; id: string; member: boolean; planner: string; user_id: string }
        Insert: { created_at?: string; id?: string; member: boolean; planner: string; user_id: string }
        Update: { created_at?: string; id?: string; member?: boolean; planner?: string; user_id?: string }
        Relationships: []
      }
      rate_limits: {
        Row: {
          bucket: string
          created_at: string
          id: number
          user_id: string
        }
        Insert: {
          bucket: string
          created_at?: string
          id?: number
          user_id: string
        }
        Update: {
          bucket?: string
          created_at?: string
          id?: number
          user_id?: string
        }
        Relationships: []
      }
      saved_places: {
        Row: {
          category: string | null
          city: string | null
          country: string | null
          created_at: string
          id: string
          lat: number
          list_id: string | null
          lng: number
          note: string | null
          pin_id: string | null
          source: string
          source_author: string | null
          source_url: string | null
          title: string
          user_id: string
          visited: boolean
        }
        Insert: {
          category?: string | null
          city?: string | null
          country?: string | null
          created_at?: string
          id?: string
          lat: number
          list_id?: string | null
          lng: number
          note?: string | null
          pin_id?: string | null
          source: string
          source_author?: string | null
          source_url?: string | null
          title: string
          user_id: string
          visited?: boolean
        }
        Update: {
          category?: string | null
          city?: string | null
          country?: string | null
          created_at?: string
          id?: string
          lat?: number
          list_id?: string | null
          lng?: number
          note?: string | null
          pin_id?: string | null
          source?: string
          source_author?: string | null
          source_url?: string | null
          title?: string
          user_id?: string
          visited?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "saved_places_list_id_fkey"
            columns: ["list_id"]
            isOneToOne: false
            referencedRelation: "trip_lists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_places_pin_id_fkey"
            columns: ["pin_id"]
            isOneToOne: false
            referencedRelation: "pins"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_day_ratings: {
        Row: {
          created_at: string
          day: number
          itinerary_id: string
          rating: string
          user_id: string
        }
        Insert: {
          created_at?: string
          day: number
          itinerary_id: string
          rating: string
          user_id?: string
        }
        Update: {
          created_at?: string
          day?: number
          itinerary_id?: string
          rating?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "trip_day_ratings_itinerary_id_fkey"
            columns: ["itinerary_id"]
            isOneToOne: false
            referencedRelation: "itineraries"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_lists: {
        Row: {
          created_at: string
          id: string
          name: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          user_id?: string
        }
        Relationships: []
      }
      trip_swaps: {
        Row: {
          created_at: string
          from_place: string
          id: string
          itinerary_id: string | null
          slot: string
          source: string
          to_place: string
          town: string
          user_id: string
        }
        Insert: {
          created_at?: string
          from_place: string
          id?: string
          itinerary_id?: string | null
          slot: string
          source: string
          to_place: string
          town: string
          user_id?: string
        }
        Update: {
          created_at?: string
          from_place?: string
          id?: string
          itinerary_id?: string | null
          slot?: string
          source?: string
          to_place?: string
          town?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "trip_swaps_itinerary_id_fkey"
            columns: ["itinerary_id"]
            isOneToOne: false
            referencedRelation: "itineraries"
            referencedColumns: ["id"]
          },
        ]
      }
      hostel_applications: {
        Row: {
          booking_url: string | null
          city: string
          created_at: string
          hostel_name: string
          id: string
          message: string | null
          review_note: string | null
          reviewed_at: string | null
          status: string
          user_id: string
          website_url: string
        }
        Insert: {
          booking_url?: string | null
          city: string
          created_at?: string
          hostel_name: string
          id?: string
          message?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          status?: string
          user_id?: string
          website_url: string
        }
        Update: {
          booking_url?: string | null
          city?: string
          created_at?: string
          hostel_name?: string
          id?: string
          message?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          status?: string
          user_id?: string
          website_url?: string
        }
        Relationships: [
          {
            foreignKeyName: "hostel_applications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
        }
        Insert: {
          blocked_id: string
          blocker_id?: string
          created_at?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
        }
        Relationships: []
      }
      content_reports: {
        Row: {
          comment_id: string | null
          created_at: string
          id: string
          profile_id: string | null
          reason: string
          reporter_id: string
          resolved_at: string | null
          target_type: string
        }
        Insert: {
          comment_id?: string | null
          created_at?: string
          id?: string
          profile_id?: string | null
          reason: string
          reporter_id?: string
          resolved_at?: string | null
          target_type: string
        }
        Update: {
          comment_id?: string | null
          created_at?: string
          id?: string
          profile_id?: string | null
          reason?: string
          reporter_id?: string
          resolved_at?: string | null
          target_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "content_reports_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "pin_comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_reports_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      pin_reaction_counts: {
        Row: {
          dislikes_count: number | null
          likes_count: number | null
          pin_id: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pin_reactions_pin_id_fkey"
            columns: ["pin_id"]
            isOneToOne: false
            referencedRelation: "pins"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      planner_allowance: {
        Args: { p_user: string; p_first: number; p_month: number; p_member_month: number }
        Returns: { member: boolean; premium_left: number; standard_left: number }[]
      }
      claim_planner_trip: {
        Args: { p_user: string; p_first: number; p_month: number; p_member_month: number }
        Returns: { trip: string | null; planner: string | null }[]
      }
      save_push_subscription: {
        Args: { p_endpoint: string; p_p256dh: string; p_auth: string; p_user_agent?: string }
        Returns: undefined
      }
      get_my_profile: {
        Args: Record<PropertyKey, never>
        Returns: {
          adult_confirmed_at: string | null
          age: number | null
          avatar_url: string | null
          bio: string | null
          country_code: string | null
          created_at: string
          dob: string | null
          first_name: string | null
          followers_count: number
          following_count: number
          handle: string | null
          hostel_name: string | null
          hostel_verified_at: string | null
          id: string
          is_admin: boolean
          last_name: string | null
          role: string
          terms_accepted_at: string | null
          username: string
        }[]
      }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  T extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"]),
> = (DefaultSchema["Tables"] & DefaultSchema["Views"])[T] extends { Row: infer R }
  ? R
  : never

export type TablesInsert<T extends keyof DefaultSchema["Tables"]> =
  DefaultSchema["Tables"][T] extends { Insert: infer I } ? I : never

export type TablesUpdate<T extends keyof DefaultSchema["Tables"]> =
  DefaultSchema["Tables"][T] extends { Update: infer U } ? U : never
