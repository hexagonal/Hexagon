import Foundations.Signatures.Paste
namespace Short.Print
open Tok
abbrev Params := List (String × Ty .value)
structure Decl where
  name : String
  wants : List Want
  params : Params
  result : Ty .value
  deriving Repr, DecidableEq

def Decl.header (d : Decl) : Header :=
  ⟨d.params.foldr (fun p ts => Ty.cons p.2 ts) Ty.stop,d.result,d.wants⟩

def params : Params → Stream
  | [] => [rp]
  | (n,t) :: ps => [low n,colon] ++ write t ++
      if ps.isEmpty then [rp] else comma :: params ps

def readParams : Nat → Stream → Option (Params × Stream)
  | 0,_ => none
  | _+1,rp :: ts => some ([],ts)
  | n+1,low x :: colon :: ts => match read n .value ts with
    | some (a,rp :: rest) => some ([(x,a)],rest)
    | some (a,comma :: rest) => match readParams n rest with
      | some (ps,more) => some ((x,a)::ps,more)
      | _ => none
    | _ => none
  | _+1,_ => none

theorem paramRound (ps : Params) (tail : Stream) (fuel : Nat)
    (h : 2 * (params ps).length + 2 ≤ fuel) :
    readParams fuel (params ps ++ tail) = some (ps,tail) := by
  induction ps generalizing fuel with
  | nil => cases fuel with
    | zero => omega
    | succ => rfl
  | cons p ps ih =>
    obtain ⟨x,t⟩ := p
    cases fuel with
    | zero => omega
    | succ n =>
      have b := sufficient t
      rw [params] at h ⊢
      cases ps with
      | nil =>
        simp only [List.isEmpty,ite_true,List.length_append,List.length_cons,List.length_nil] at h
        simp only [List.isEmpty,ite_true,List.append_assoc,List.cons_append,List.nil_append]
        erw [readParams,round t (rp :: tail) n (by omega)]; rfl
      | cons q qs =>
        simp only [List.isEmpty,Bool.false_eq_true,ite_false,List.length_append,List.length_cons,
          List.length_nil] at h
        simp only [List.isEmpty,Bool.false_eq_true,ite_false,List.append_assoc,List.cons_append,
          List.nil_append]
        erw [readParams,round t (comma :: (params (q::qs) ++ tail)) n (by omega)]
        simp only [follow]
        rw [ih n (by omega)]

def emit (d : Decl) : Stream :=
  [kwLet,low d.name] ++ brackets d.wants ++ [lp] ++ params d.params ++
    [colon] ++ write d.result ++ [equals]

def readDecl (fuel : Nat) : Stream → Option (Decl × Stream)
  | kwLet :: low f :: rest => do
    let (ws,lp :: args) ← parse fuel rest | none
    let (ps,colon :: endTy) ← readParams fuel args | none
    let (r,equals :: body) ← read fuel .value endTy | none
    return (⟨f,ws,ps,r⟩,body)
  | _ => none

theorem fullRound (d : Decl) (body : Stream) (n : Nat) (h : 2 * (emit d).length + 2 ≤ n) :
    readDecl n (emit d ++ body) = some (d,body) := by
  have b := sufficient d.result
  have c := enough d.wants
  have bnd : budget d.wants ≤ 2 * (brackets d.wants).length + 2 := by
    unfold brackets
    split
    · next e => simp [List.isEmpty_iff.mp e,budget]
    · simp only [List.length_cons]; omega
  simp only [emit,List.length_append,List.length_cons,List.length_nil] at h
  simp only [emit,List.append_assoc,List.cons_append,List.nil_append]
  rw [readDecl,bracketsRound _ _ _ (by omega)]
  simp only [Bind.bind,Option.bind]
  rw [paramRound _ _ _ (by omega)]
  simp only []
  erw [round d.result (equals :: body) n (by omega)]
  rfl

def reconstruct (fixed : List Key) (source : Stream) : Option (List Key × Decl × Stream) := do
  let (d,body) ← readDecl (2 * source.length + 2) source
  if bound fixed d.header then some (keys fixed d.header,d,body) else none

theorem explicitToShort {fixed : List Key} (d : Decl) {ks : List Key}
    (ok : bound fixed d.header = true) (decl : Explicit fixed d.header ks) (body : Stream) :
    ∃ rebuilt, reconstruct fixed (emit d ++ body) = some (rebuilt,d,body) ∧
      ks.Perm rebuilt ∧ ∀ base p a r g,
        instanceOf base ks p d.header a r g ↔ instanceOf base rebuilt p d.header a r g := by
  refine ⟨_,?_,uniqueBinders decl,exactInstances decl⟩
  unfold reconstruct
  rw [fullRound _ _ _ (by rw [List.length_append]; omega)]
  simp [ok]

theorem reject {fixed : List Key} (d : Decl)
    (bad : bound fixed d.header = false) (body : Stream) :
    reconstruct fixed (emit d ++ body) = none := by
  unfold reconstruct
  rw [fullRound _ _ _ (by rw [List.length_append]; omega)]
  simp [bad]
end Short.Print
