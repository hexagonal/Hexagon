import Callbacks.Construction
namespace CallStudy
namespace Origin
open Spine Construction Construction.Form

-- At a shared position a goal can be compulsory regardless of whether
-- it was demanded first or supplied by a peer. Keep those roles apart.
def forced (s : Bool) (x : T) := ∀ u, fits s x u → x = u
instance (s x) : Decidable (forced s x) := by unfold forced; infer_instance
theorem maximums : ∀ s x, forced s x ↔ x = 3 ∨ (s = true ∧ x = 2) := by decide
theorem compulsory (s x) (h : forced s x) (u : T) :
    fits s x u ↔ x = u :=
  ⟨h u,fun e => by rw [e]; exact Friendly.refl ..⟩

inductive Role where
  | peer | receiver
open Role
structure Evidence where
  role : Role
  value : T
def early (fs : List Evidence) : Option T :=
  (fs.filterMap fun f => match f.role with
    | receiver => some f.value
    | peer => none).min?
-- The minimum here is used only after consistency of exact facts.
def consistent (fs : List Evidence) (t : T) := ∀ f ∈ fs, f.value = t

theorem peerNever (fs : List Evidence) (x : T) :
    early (⟨peer,x⟩ :: fs) = early fs := by simp [early]
theorem genuine (fs : List Evidence) (t : T) (h : consistent fs t) :
    early fs = some t ↔ ∃ f ∈ fs, f.role = receiver := by
  simp only [early,List.min?_eq_some_iff,List.mem_filterMap]
  constructor
  · rintro ⟨⟨⟨r,v⟩,m,q⟩,_⟩
    cases r
    · contradiction
    · exact ⟨_,m,rfl⟩
  · rintro ⟨f,m,r⟩
    refine ⟨⟨f,m,by rw [r]; exact congrArg some (h f m)⟩,?_⟩
    rintro _ ⟨⟨k,v⟩,n,q⟩
    cases k
    · contradiction
    · have z := h _ n
      simp at q z
      rw [← q,z]; exact Nat.le_refl _

-- Same compulsory equation on the shared element, opposite decisions.
def facts : Role → List Evidence
  | peer => [⟨peer,3⟩]
  | receiver => [⟨peer,3⟩,⟨receiver,3⟩]
def erased (r : Role) := fun x => x ∈ (facts r).map Evidence.value
def answer (r : Role) := result (joint mapped rs) (early (facts r))
theorem impossible :
    ¬ ∃ decideFromValues : (T → Prop) → Option T,
      ∀ r, decideFromValues (erased r) = answer r := by
  rintro ⟨f,h⟩
  have eq : erased peer = erased receiver := by funext x; simp [erased,facts]
  exact (by decide : answer peer ≠ answer receiver)
    ((h peer).symm.trans ((congrArg f eq).trans (h receiver)))

-- A forced wider common type is still enforced on all delivered values.
theorem retained (ps : Parts) (x t : T) (s : Bool) (d : Option T)
    (m : (s,x) ∈ ps) (h : forced s x) (q : finish ps d = some t) :
    t = x :=
  (h t (((Construction.exact ..).mp q).1 _ m)).symm

def ratExample (direct : Bool) := Spine.run false
  (.merge (.unfinished ⟨1,[1]⟩) (.done 3)) (if direct then some 3 else none)
-- Mapped row, and the other direction for the integer-only body.
#guard answer peer == none
#guard answer receiver == some 3
#guard ratExample false == some 3
#guard ratExample true == none
end Origin
end CallStudy
