import Calls.BoundsForCalls
import Foundations.Twice
namespace CallStudy
namespace RepeatedExamples
open Visible Shape Diamond Shared

-- f : hole 0, each call initially gets a different formal and result.
def calls (a b : Input) : List Call :=
  [⟨hole 0,[(hole 1,a)],hole 2⟩,⟨hole 0,[(hole 3,b)],hole 4⟩]
def iface := arrow [hole 0] (pair (hole 2) (hole 4))
def signature (d r : Shape) := arrow [arrow [d] r] (pair r r)
def model (d r : Shape) : Sub
  | 0 => arrow [d] r
  | 1 | 3 => d
  | 2 | 4 => r
  | n+5 => hole (n+5)

-- A known source leaves a requirement, even if it is the sole source.
theorem known (C x y ty) :
    instances C (body (calls (.known x) (.known y)) []) iface ty ↔
    ∃ d r, C d (source x) ∧ C d (source y) ∧ signature d r = ty := by
  rw [principal]
  simp [admits,body,row,calls,emit,holds,arrow,spine,act,iface,pair,signature]
  constructor
  · rintro ⟨ρ,⟨h1,k1,h2,k2⟩,rfl⟩
    rw [h1] at h2
    simp at h2
    obtain ⟨e,g⟩ := h2
    exact ⟨ρ 1,k1,by rwa [e],ρ 2,by rw [h1,g]⟩
  · rintro ⟨d,h,k,r,rfl⟩
    exact ⟨model d r,⟨rfl,h,rfl,k⟩,rfl⟩

-- General both(f,x,y): the two ordinary arguments are unresolved,
-- so each unifies with the corresponding domain.
def full := arrow [hole 0,hole 5,hole 6] (pair (hole 2) (hole 4))
def helper (d r : Shape) := arrow [arrow [d] r,d,d] (pair r r)

theorem openPair (C ty) :
    instances C (body (calls (.exact (hole 5)) (.exact (hole 6))) []) full ty ↔
      ∃ d r, helper d r = ty := by
  rw [principal]
  simp [admits,body,row,calls,emit,holds,arrow,spine,act,full,pair,helper]
  constructor
  · rintro ⟨ρ,⟨h1,k1,h2,k2⟩,rfl⟩
    rw [h1] at h2
    simp at h2
    obtain ⟨e,g⟩ := h2
    exact ⟨ρ 1,ρ 2,by rw [h1,k1,k2,e,g]⟩
  · rintro ⟨d,r,rfl⟩
    let ρ : Sub := fun j => if j = 5 ∨ j = 6 then d else model d r j
    exact ⟨ρ,⟨rfl,rfl,rfl,rfl⟩,rfl⟩

-- Calling both(f,n,i) with an open f and the helper's shared domain.
-- The callback position is matched by arrow equality. The concrete
-- arguments are checked at the two occurrences of the same domain.
def via (x y : Ty) : List Evidence :=
  [.eq (hole 0) (arrow [hole 1] (hole 2)),
   .need (hole 1) (source x),.need (hole 1) (source y)]
def viaFace := arrow [hole 0] (pair (hole 2) (hole 2))
theorem helperAgreement (C x y ty) :
    instances C (body (calls (.known x) (.known y)) []) iface ty ↔
      instances C (via x y) viaFace ty := by
  rw [known,principal]
  simp [via,admits,holds,viaFace,signature,arrow,pair,spine,act]
  constructor
  · rintro ⟨d,h,k,r,rfl⟩
    exact ⟨model d r,⟨rfl,h,k⟩,rfl⟩
  · rintro ⟨ρ,⟨h,k,l⟩,rfl⟩
    exact ⟨ρ 1,k,l,ρ 2,by rw [h]⟩

-- On a direct callback, its instantiated input must match exactly.
-- The predicate interpretation is supplied by the arithmetic model.
theorem concrete (C : Meaning) (encode : Ty → Shape)
    (law : ∀ d req, C (encode d) req ↔ Fits req d) (d r) :
    instances C (body (calls (.known .nat) (.known .int)) []) iface
      (signature (encode d) r) ↔ Wide .int d := by
  rw [known]
  have eq (a b) : signature a b = signature (encode d) r ↔ a = encode d ∧ b = r := by
    simp [signature,arrow,spine,pair]
  simp only [eq]
  constructor
  · rintro ⟨_,_,_,k,rfl,rfl⟩
    exact (source_ok ..).mp ((law ..).mp k)
  · intro h
    exact ⟨_,_,(law ..).mpr ((source_ok ..).mpr (closed (show Wide .nat .int from rfl) h)),
      (law ..).mpr ((source_ok ..).mpr h),rfl,rfl⟩

#guard (publish (body (calls (.known .nat) (.known .int)) []) iface).isSome
#guard (publish (body (calls (.known .int) (.known .nat)) []) iface).isSome
#guard (publish (body (calls (.exact (hole 0)) (.known .int)) []) iface).isNone
#guard (publish (body [⟨hole 0,[(hole 1,.known .nat)],hole 2⟩,
    ⟨hole 0,[(hole 3,.known .nat),(hole 4,.known .int)],hole 5⟩] []) iface).isNone
#guard (publish (body (calls (.exact (atom 4)) (.exact (atom 5))) []) iface).isNone
#guard (publish (body (calls (.exact (hole 5)) (.exact (hole 6))) []) full).isSome
#guard BoundsForCalls.collect [.nat,.int] == .generic .signed
#guard BoundsForCalls.collect [.int,.nat,.nat] == .generic .signed
#guard BoundsForCalls.collect [.dec,.rat] == .generic .frac
#guard BoundsForCalls.collect [.fp,.int] == .fail
#guard BoundsForCalls.collect [.nat,.user 17 .signed] == .pin (.user 17 .signed)
-- Feeding the first result into the next call is an open/open equation.
-- This is the one-known-argument variant of the published twice control.
def loopFace := arrow [hole 0] (hole 4)
theorem feed (C x ty) :
    instances C (body (calls (.known x) (.exact (hole 2))) []) loopFace ty ↔
      ∃ d, C d (source x) ∧ arrow [arrow [d] d] d = ty := by
  rw [principal]
  simp [admits,body,row,calls,emit,holds,arrow,spine,act,loopFace]
  constructor
  · rintro ⟨ρ,⟨h1,k1,h2,k2⟩,rfl⟩
    rw [h1] at h2
    simp at h2
    obtain ⟨e,g⟩ := h2
    exact ⟨ρ 1,k1,by rw [h1,e,←g,k2]⟩
  · rintro ⟨d,h,rfl⟩
    exact ⟨model d d,⟨rfl,h,rfl,rfl⟩,rfl⟩

-- A class may receive an unresolved input and an established integer.
def mixedFace := arrow [hole 0,hole 5] (pair (hole 2) (hole 4))
theorem oneOpen (C x ty) :
    instances C (body (calls (.exact (hole 5)) (.known x)) []) mixedFace ty ↔
    ∃ d, C d (source x) ∧ ∃ r, arrow [arrow [d] r,d] (pair r r) = ty := by
  rw [principal]
  simp [admits,body,row,calls,emit,holds,arrow,spine,act,mixedFace,pair]
  constructor
  · rintro ⟨ρ,⟨h1,k1,h2,k2⟩,rfl⟩
    rw [h1] at h2
    simp at h2
    obtain ⟨e,g⟩ := h2
    exact ⟨ρ 3,k2,ρ 4,by rw [h1,k1,e,g]⟩
  · rintro ⟨d,h,r,rfl⟩
    let ρ : Sub := fun j => if j = 5 then d else model d r j
    exact ⟨ρ,⟨rfl,rfl,rfl,h⟩,rfl⟩

-- Duplicating one requirement is inert. This covers two calls and one
-- call at the same arrow as far as their input condition is concerned.
theorem copies (x y : Ty) : Fits (BoundsForCalls.collect [x,x]) y ↔ Wide x y := by
  simp [BoundsForCalls.exact]

-- Ordinary generalisation gets a different callee hole at each use.
-- A local alias of a monomorphic f is linked by an ordinary equation.
def separate : List Call :=
  [⟨hole 0,[(hole 1,.exact (atom 4))],hole 2⟩,
   ⟨hole 7,[(hole 3,.exact (atom 5))],hole 4⟩]
#guard (publish (body separate []) iface).isSome
#guard (publish (body separate [.eq (hole 0) (hole 7)]) iface).isNone
#guard (publish (body (calls (.known .nat) (.known .int)) [.eq (hole 2) (atom 4),
    .eq (hole 4) (atom 5)]) iface).isNone
end RepeatedExamples
end CallStudy
