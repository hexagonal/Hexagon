import Callbacks.Readers
namespace CallStudy
namespace Interactions
open Spine Construction Readers
open Chains.Plan
abbrev Slot := Chains.Plan

-- A call with an existing scalar at this position. The conversion site
-- for the scalar is different from the view of an existing vector.
def pack : Option T → Slot
  | none => bad
  | some t => stored t

def append (x : T) : Slot → Slot
  | fresh ps => fresh (ps ++ [(false,x)])
  | stored t => pack (finish [(true,t),(false,x)] none)
  | bad => bad

def chain (p : Slot) (xs : List T) := xs.foldl (fun a t => append t a) p

theorem mixed (ps xs) :
    chain (fresh ps) xs = fresh (ps ++ xs.map (fun x => (false,x))) := by
  induction xs generalizing ps <;> simp_all [chain,append]

-- The distinction between an empty literal and no literal has to
-- survive even when their lists of lower bounds are identical.
def singleton (x : T) : Slot := pack (finish [(false,x)] none)
def promote (p : Slot) (u : T) := Chains.run (Chains.join p (stored u)) none

theorem emptyContrast : ∀ x u : T,
    (promote (append x (fresh [])) u = some u ∧
     promote (singleton x) u = none) ↔ x = 2 ∧ u = 3 := by decide

-- A fresh body whose signature uses this position, with no independent
-- commitment in its header. 'writes' is the result of one local descent.
-- For an existing state we can check that state yet withhold it as an
-- early request from producers nested in the body.
abbrev Code := Option T → Option Parts
def inputs (d : Option T) : Slot → Option T
  | fresh _ => d
  | _ => none
def settle (p : Slot) (rs : Reads) (d : Option T) (out : Parts) : Option T :=
  match p with
  | bad => none
  | stored t => localType out rs (some t)
  | fresh ps => localType (ps ++ out) rs d

def closeCall (p : Slot) (rs : Reads) (d : Option T) (body : Code) : Slot :=
  pack ((body (inputs d p)).bind (settle p rs d))

theorem fixed (x rs d b) : closeCall (stored x) rs d b = closeCall (stored x) rs none b := rfl

theorem localCheck (ps rs d b t) :
    closeCall (fresh ps) rs d b = stored t ↔
    ∃ out, b d = some out ∧ chosen (ps ++ out) d t ∧ safe rs t := by
  simp only [closeCall,inputs]
  have packed (v : Option T) : pack v = stored t ↔ v = some t := by cases v <;> simp [pack]
  cases b d <;> simp [packed,settle,success,Construction.exact]

-- A body may emit a pending scalar, a genuine literal, or a completed
-- vector. It never receives a destination from a mere peer.
def raw (ps : Parts) : Code := fun _ => some ps
def vector (p : Slot) : Code := fun _ => Chains.parts p
def produced (source : T) : Code := fun d =>
  Chains.parts (closeCall (fresh []) [] d (raw [(false,source)]))
def filter (p : Slot) (d : Option T) := closeCall p [] d (raw [])

theorem onceSealed (p rs b d u) :
    promote (closeCall p rs d b) u =
    ((b (inputs d p)).bind (settle p rs d)).bind (fun t => joinAt true t u) := by
  unfold closeCall
  cases (b (inputs d p)).bind (settle p rs d) with
  | none => rfl
  | some t =>
    simp only [pack,Option.bind_some,promote,Chains.join]
    cases h : joinAt true t u with
    | none => rfl
    | some v =>
      change finish [(true,v)] none = some v
      rw [Boundary.supplied]
      simp [accepts,fits,Friendly.refl]

-- Uniformly for any chain of append operations with a literal receiver,
-- a filter checks at the local choice, or at a direct destination.
theorem filterChain (ps xs d t) :
    filter (chain (fresh ps) xs) d = stored t ↔
    finish (ps ++ xs.map (fun x => (false,x))) d = some t := by
  rw [mixed,filter,localCheck,Construction.exact]
  simp [raw,safe]

-- A restriction that closes every literal at the first call and a policy
-- that waits through a reader both miss cases. An outer peer invokes no body.
def price : Slot := fresh [(false,2)]
def counts : Slot := stored 0
def rs : Slot := stored 3
def cat := Chains.join
def done (p : Slot) := Chains.run p none
#guard done (cat (cat counts price) rs) == some 3
#guard done (cat counts (cat price rs)) == some 3
#guard done (chain price [2,3]) == some 3
#guard done (chain (fresh []) [2,3]) == some 3
#guard done (chain counts [2,3]) == none
#guard promote (append 2 price) 3 == some 3
#guard promote (append 2 (fresh [])) 3 == some 3
#guard promote (singleton 2) 3 == none
#guard promote (filter price none) 3 == none
#guard done (filter price (some 3)) == some 3
#guard promote (filter (append 2 price) none) 3 == none
#guard done (filter (append 2 price) (some 3)) == some 3
#guard done (filter (stored 2) (some 3)) == some 2
#guard Chains.run (filter (stored 2) (some 3)) (some 3) == none
#guard done (closeCall (fresh []) [] (some 3) (raw [(false,2)])) == some 3
#guard done (closeCall rs [] none (vector price)) == some 3
#guard done (closeCall rs [] none (produced 2)) == none
#guard done (closeCall rs [] none (fun _ => produced 2 (some 3))) == some 3
#guard done (closeCall rs [] none (vector (append 2 price))) == some 3
#guard done (closeCall rs [] none (fun d => Chains.parts (filter price d))) == none

-- Appending one established scalar to an established vector supplies no
-- fresh literal. Replacing it by a singleton literal introduces one.
theorem appendVsConcat : ∀ x y u : T,
    (promote (cat (stored x) (fresh [(false,y)])) u = some u ∧
      promote (append y (stored x)) u = none) ↔
      (x = 0 ∨ x = 1) ∧ y = 2 ∧ u = 3 := by decide

-- Merely adding fresh syntax cannot make a stored decimal re-encodable.
theorem storedBlock (ps : Parts) :
    ¬ Chains.can (cat (stored 2) (fresh ps)) 3 := by
  rw [cat,Chains.merged]
  have bad : ¬Chains.can (stored 2) 3 := by simp [Chains.can,Chains.parts,accepts,fits,Friendly.view]; decide
  exact fun h => bad h.1
end Interactions
end CallStudy
