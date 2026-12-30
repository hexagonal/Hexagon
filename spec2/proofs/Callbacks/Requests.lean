import Callbacks.ExamplesNestedCalls
namespace CallStudy
namespace Requests
open Spine
-- One still-open scalar or element input shared by a definition.
-- Code concerns one position after arrow matching and lookup.
-- A producer has an internal slot and may read the external input too.
-- A feedback callback instead checks against the input as state.
inductive Term where
 | input
 | fixed (t : T)
 | producer (b : Body) (captures : List T)
 | feedback (b : Body)
 | joint (l r : Term)
 | linked (x : Term)
 | bindLocal (x : Term)
 | requireAt (t : T) (x : Term)
open Term

def deliver (s : Bool) (d : Option T) (x : Option T) := useAt s (.ready x) d
def combineAt (s : Bool) (x y : Option T) :=
  x.bind fun l => y.bind fun r => joinAt s l r

structure Work where
  asks : List T
  verify : T → Option T

-- Collect requests and compile the remaining check in the same descent.
-- d is a destination along this expression. Later uses may reach a shared
-- input across a binding but cannot direct an earlier internal producer.
def collect (s : Bool) : Term → Option T → List T → Work
  | input,d,uses => ⟨d.toList ++ uses,fun x => deliver s d (some x)⟩
  | fixed t,d,_ => ⟨[],fun _ => deliver s d (some t)⟩
  | producer b caps,d,_ =>
      let z := body b d
      ⟨caps,fun x => if ∀ r ∈ caps, fits false x r then z else none⟩
  | feedback b,d,uses =>
      ⟨d.toList ++ uses ++ b.reads,fun x => deliver s d (body b (some x))⟩
  | joint l r,d,uses =>
      let a := collect s l d uses
      let b := collect s r d uses
      ⟨a.asks ++ b.asks,fun x => combineAt s (a.verify x) (b.verify x)⟩
  | linked e,d,uses => collect s e d uses
  | bindLocal e,d,uses =>
      let a := collect s e none (d.toList ++ uses)
      ⟨a.asks,fun x => deliver s d (a.verify x)⟩
  | requireAt t e,d,_ =>
      let a := collect s e (some t) []
      ⟨a.asks,fun x => deliver s d (a.verify x)⟩

-- Independent reference check when the input type has already been written.
def written (s : Bool) (x : T) : Term → Option T → Option T
  | input,d => deliver s d (some x)
  | fixed t,d => deliver s d (some t)
  | producer b caps,d => if ∀ r ∈ caps, fits false x r then body b d else none
  | feedback b,d => deliver s d (body b (some x))
  | joint l r,d => combineAt s (written s x l d) (written s x r d)
  | linked e,d => written s x e d
  | bindLocal e,d => deliver s d (written s x e none)
  | requireAt t e,d => deliver s d (written s x e (some t))

theorem writeBack (s e d later x) :
    (collect s e d later).verify x = written s x e d := by
  induction e generalizing d later <;> simp_all [written,collect]

-- External uses are fixed requests made elsewhere in the definition.
-- The least actual request is checked at every use, including its mode.
-- None for an empty list means this decision procedure does not apply.
def infer (s : Bool) (e : Term) (d : Option T) (other : List T) : Option (T × T) := do
  let w := collect s e d []
  let x ← (other ++ w.asks).min?
  if ∀ r ∈ other, fits s x r then
    return (x,← w.verify x)
  else none

theorem criterion (s e d other x y) :
    infer s e d other = some (x,y) ↔
    let rs := other ++ (collect s e d []).asks
    (x ∈ rs ∧ ∀ r ∈ rs, x ≤ r) ∧ (∀ r ∈ other, fits s x r) ∧
      written s x e d = some y := by
  simp only [infer,bind,Option.bind_eq_some_iff,List.min?_eq_some_iff,writeBack]
  constructor
  · rintro ⟨a,h,k⟩
    split at k
    · next t =>
      obtain ⟨b,w,j⟩ := Option.bind_eq_some_iff.mp k
      cases j; exact ⟨h,t,w⟩
    · contradiction
  · rintro ⟨h,t,w⟩
    refine ⟨x,h,?_⟩
    simp [w]; exact t

theorem representation (s e d other x y) (h : infer s e d other = some (x,y)) :
    written s x e d = some y := ((criterion ..).mp h).2.2

theorem otherOrder (s e d) {rs ss : List T} (p : ∀ t, t ∈ rs ↔ t ∈ ss) :
    infer s e d rs = infer s e d ss := by
  apply Option.ext
  rintro ⟨x,y⟩
  simp only [criterion,List.mem_append,p]

theorem commutes (s l r d ext) :
    infer s (joint l r) d ext = infer s (joint r l) d ext := by
  have sw (a b : Option T) : combineAt s a b = combineAt s b a := by
    cases a <;> cases b <;> simp [combineAt,Spine.swap s]
  apply Option.ext
  rintro ⟨x,y⟩
  simp only [criterion,collect,written,List.mem_append,sw (written s x l d) (written s x r d),or_comm]
end Requests
end CallStudy
