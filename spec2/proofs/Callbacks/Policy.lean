import Callbacks.Interactions
import Callbacks.Feedback
namespace CallStudy
namespace Policy
open Visible Visible.Shape Spine Readers Interactions Chains.Plan

-- Work on a still-open solved leaf. The arguments are the parameter types
-- of fresh callbacks. A read of a component can be nested under a constructor.
def occursIn (a : Shape) : Shape → Prop
  | app l r => a = app l r ∨ occursIn a l ∨ occursIn a r
  | hole i => a = hole i
  | atom i => a = atom i

theorem substitution (a b σ) (h : occursIn a b) : occursIn (act σ a) (act σ b) := by
  induction b with
  | app l r p q =>
    simp only [occursIn] at h
    rcases h with e|e|e
    · rw [e]; exact Or.inl rfl
    · exact Or.inr (Or.inl (p e))
    · exact Or.inr (Or.inr (q e))
  | atom => cases h; rfl
  | hole i =>
    cases h
    change occursIn (σ i) (σ i)
    cases σ i <;> simp [occursIn]

theorem holeOccurs (i b) : i ∈ fv b ↔ occursIn (hole i) b := by
  induction b <;> simp_all [fv,occursIn]

def test (es : Equations) (target : Shape) (params : List Shape) : Option Bool :=
  match solve es with
  | .impossible _ => none
  | .ok σ _ _ =>
    match act σ target with
    | hole i => some (params.any (fun p => (fv (act σ p)).contains i))
    | _ => none

def necessary (es : Equations) (target : Shape) (params : List Shape) :=
  ∀ ρ, solves ρ es → ∃ p ∈ params, occursIn (act ρ target) (act ρ p)

theorem criterion (es t ps b) (h : test es t ps = some b) :
    b = true ↔ necessary es t ps := by
  unfold test at h
  cases sol : solve es with
  | impossible bad => simp [sol] at h
  | ok σ good mgu =>
    rw [sol] at h
    cases e : act σ t with
    | app | atom => simp [e] at h
    | hole i =>
      simp only [e,Option.some.injEq] at h
      rw [← h,List.any_eq_true]
      simp only [List.contains_iff_mem,holeOccurs]
      constructor
      · rintro ⟨p,m,w⟩ ρ ok
        have f : act ρ ∘ σ = ρ := funext (mgu ρ ok)
        refine ⟨p,m,?_⟩
        rw [← f,comp,comp,e]
        exact substitution _ _ _ w
      · intro v
        simpa only [e] using v σ good

-- A filter-like call. An unrelated callback has its own obligations,
-- already discharged here. This position has no new result contributions.
def pass (es : Equations) (t : Shape) (ps : List Shape) (d : Option T) (x : Slot) : Slot :=
  match test es t ps with
  | some true => Interactions.filter x d
  | some false => x
  | none => bad

theorem policy (es t ps b) (h : test es t ps = some b) :
    (promote (pass es t ps none price) 3 = none ↔ necessary es t ps) ∧
    Chains.run (pass es t ps (some 3) price) (some 3) = some 3 := by
  rw [← criterion _ _ _ _ h]
  simp only [pass,h]
  cases b <;> decide

#guard test [] (.hole 0) [.hole 0] == some true
#guard test [] (.hole 0) [.hole 1] == some false
#guard test [] (.hole 0) [] == some false
#guard test [(.hole 1,.app (.atom 9) (.hole 0))] (.hole 0) [.hole 1] == some true
#guard test Signals.applyId Signals.a [Signals.b] == some true
#guard test Signals.applyFresh Signals.a [Signals.b] == some false

-- The feedback example cannot assume a concrete type before the body.
def intStep : Spine.Body := ⟨1,[1]⟩
#guard Construction.finish [] none == none
#guard localType [(false,1)] [1] none == some 1
#guard peer false [(false,1)] [1] 3 == some 3
#guard localType [(false,1)] [1] (some 3) == none
#guard Requests.infer false (.feedback intStep) (some 3) [] == some (1,3)

-- Once the input arrow is fixed, the remaining question is whether
-- there is a fresh return site. No implicit wrapper for existing arrows.
inductive Fn where
  | existing (t : T)
  | lambda (code : Option T → Option T)

def returnAt (t : T) (d : Option T) : Fn → Option T
  | .existing x => if x = t then some t else none
  | .lambda body => (body d).bind (fun x => check false x t)
def constant (x : T) := Fn.lambda (fun _ => some x)
theorem arrows (x t : T) :
    (returnAt t none (.existing x) = some t ↔ x = t) ∧
    (returnAt t none (constant x) = some t ↔ fits false x t) := by
  simp [returnAt,constant,checkOk]

def nested (x : T) (b : Spine.Body) := Fn.lambda (fun d => do
  let z ← Spine.body b d
  joinAt false x z)
theorem nestedStep (b : Spine.Body) (t x : T) (h : Spine.body b none = some x)
    (le : fits false x t) :
    returnAt t none (nested t b) = some t ∧
    (returnAt t (some t) (nested t b) = some t ↔ safe b.reads t) := by
  have j : joinAt false t x = some t :=
    (joinOk ..).mpr ⟨Friendly.refl ..,le,fun _ w _ => w⟩
  have k : joinAt false t t = some t := by simp [joinAt,fits,Friendly.refl]
  have src : b.source = x := by
    simp only [Spine.body,Option.getD] at h
    split at h <;> simp_all
  have r : fits false b.source t := src.symm ▸ le
  simp only [returnAt,nested,h,bind,Option.bind_some,j,Spine.self,true_and]
  simp only [Spine.body,Option.getD,r,true_and,safe]
  split <;> simp_all [Spine.self]
#guard returnAt 3 none (constant 2) == some 3
#guard returnAt 3 none (.existing 2) == none
#guard returnAt 3 none (nested 3 intStep) == some 3
#guard returnAt 3 (some 3) (nested 3 intStep) == none
-- The peer may appear in either order. Returning a scalar through a
-- fresh lambda is allowed. Changing an existing function is not.
def arrowsAt (t : T) (fs : List Fn) :=
  ∀ f ∈ fs, returnAt t none f = some t
theorem siblings (t : T) (fs gs : List Fn) (p : fs.Perm gs) :
    arrowsAt t fs ↔ arrowsAt t gs := by simp only [arrowsAt,p.mem_iff]
theorem paired (t x : T) :
    arrowsAt t [.existing t, constant x] ↔ fits false x t := by
  simp [arrowsAt,(arrows t t).1,(arrows x t).2]
theorem twoStored (t x : T) :
    arrowsAt t [.existing t, .existing x] ↔ x = t := by
  simp [arrowsAt,(arrows t t).1,(arrows x t).1]
end Policy
end CallStudy
