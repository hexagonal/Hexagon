import Callbacks.Destinations
namespace CallStudy
namespace Extension
open Slots Slots.Mode Slots.Answer Spine

-- A stored user product or sum is rigid. A permitted stored view can
-- pass through a payload path containing only the five allowed widenings
-- and scalar leaves. Any intervening equality-only layer blocks it.
def barrier (m : Mode) (ps : Facts) :=
  m = rigid ∨ (m = view ∧ ∀ p ∈ ps, p.1 ≠ rigid)

theorem pass (m ps t u) (b : barrier m ps) (h : legal ps t)
    (use : fitsAt m t u) : legal ps u := by
  rcases b with rfl | ⟨rfl,path⟩
  · change t = u at use
    exact use ▸ h
  · rintro ⟨k,x⟩ hx
    have allowed : k ≠ rigid := path _ hx
    have start : fitsAt k x t := h _ hx
    change fitsAt k x u
    cases k with
    | rigid => contradiction
    | scalar =>
      exact Friendly.trans (show fits false x t from start)
        (show fits false t u from ⟨(show fits true t u from use).1,by simp⟩)
    | view => exact Friendly.trans (show fits true x t from start) (show fits true t u from use)

-- Early completion can only lose a successful choice when the combined
-- result needs a conversion the newly completed layer cannot perform.
theorem boundary (ps qs : Facts) (m t u) (path : barrier m ps)
    (inner : select ps none = atType t) :
    select ((m,t)::qs) none = atType u ↔
    select (ps ++ qs) none = atType u ∧ fitsAt m t u := by
  have ⟨ok,src⟩ := (chosen ..).mp inner
  rw [chosen,chosen]
  have cons : legal ((m,t)::qs) u ↔ fitsAt m t u ∧ legal qs u := by simp [legal]
  have cat : legal (ps ++ qs) u ↔ legal ps u ∧ legal qs u := by
    simp [legal,or_imp,forall_and]
  rw [cons,cat]
  constructor
  · rintro ⟨⟨fit,tail⟩,p,h,eq⟩
    refine ⟨⟨⟨pass _ _ _ _ path ok fit,tail⟩,?_⟩,fit⟩
    rcases List.mem_cons.mp h with rfl | inTail
    · obtain ⟨q,member,w⟩ := src
      exact ⟨q,List.mem_append_left _ member,w.trans eq⟩
    · exact ⟨p,List.mem_append_right _ inTail,eq⟩
  · rintro ⟨⟨⟨_,tail⟩,p,h,eq⟩,fit⟩
    refine ⟨⟨fit,tail⟩,?_⟩
    rcases List.mem_append.mp h with inside | outside
    · have le : p.2 ≤ t := lower _ _ _ (ok p inside)
      have back : t ≤ u := lower _ _ _ fit
      exact ⟨_,List.mem_cons_self,Fin.ext (Nat.le_antisymm back (eq ▸ le))⟩
    · exact ⟨p,List.mem_cons_of_mem _ outside,eq⟩

-- The condition matters. An Option surrounding a completed Box must
-- not erase the inner equality requirement.
#guard select [(view,0),(scalar,1)] none == atType 1
#guard select [(rigid,0),(scalar,1)] none == reject
end Extension
end CallStudy
